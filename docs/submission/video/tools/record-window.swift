import AppKit
import AVFoundation
import CoreMedia
import Foundation
import ScreenCaptureKit

enum CaptureError: Error {
    case windowNotFound
    case invalidGeometry
    case writerFailed
    case invalidTimestamp
}

func emit(_ object: [String: Any]) {
    let data = try! JSONSerialization.data(withJSONObject: object)
    FileHandle.standardOutput.write(data + Data([10]))
}

final class WindowWriter: NSObject, SCStreamOutput, @unchecked Sendable {
    let writer: AVAssetWriter
    let input: AVAssetWriterInput
    let queue = DispatchQueue(label: "game-window-capture")
    var first: CMTime?
    var timestamps: [Double] = []
    var dropped = 0
    var incomplete: [String: Int] = [:]
    private var invalidTimestamp = false
    private let hostClock = CMClockGetHostTimeClock()

    init(path: String) throws {
        writer = try AVAssetWriter(outputURL: URL(fileURLWithPath: path), fileType: .mp4)
        input = AVAssetWriterInput(mediaType: .video, outputSettings: [
            AVVideoCodecKey: AVVideoCodecType.h264,
            AVVideoWidthKey: 1920,
            AVVideoHeightKey: 1080,
            AVVideoCompressionPropertiesKey: [
                AVVideoAverageBitRateKey: 24_000_000,
                AVVideoExpectedSourceFrameRateKey: 60,
                AVVideoMaxKeyFrameIntervalKey: 120
            ]
        ])
        input.expectsMediaDataInRealTime = true
        writer.add(input)
        super.init()
        guard writer.startWriting() else { throw writer.error ?? CaptureError.writerFailed }
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer buffer: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .screen, buffer.isValid,
              let attachments = CMSampleBufferGetSampleAttachmentsArray(buffer, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]],
              let status = attachments.first?[.status] as? Int else { return }
        guard status == SCFrameStatus.complete.rawValue, buffer.imageBuffer != nil else {
            incomplete[String(status), default: 0] += 1
            return
        }

        let pts = buffer.presentationTimeStamp
        guard pts.isNumeric else {
            invalidTimestamp = true
            return
        }
        if first == nil {
            first = pts
            writer.startSession(atSourceTime: pts)
            let origin = Date().timeIntervalSince1970 + pts.seconds - CMClockGetTime(hostClock).seconds
            emit(["event": "ready", "origin": origin])
        }
        guard input.isReadyForMoreMediaData, input.append(buffer) else {
            dropped += 1
            return
        }
        timestamps.append((pts - first!).seconds)
    }

    func finish() async throws {
        queue.sync {
            input.markAsFinished()
        }
        await writer.finishWriting()
        guard writer.status == .completed else { throw writer.error ?? CaptureError.writerFailed }
        guard !invalidTimestamp else { throw CaptureError.invalidTimestamp }
        emit(["event": "finished", "frames": timestamps, "writerDrops": dropped, "otherFrameStatuses": incomplete])
    }
}

@main struct Capture {
    @MainActor static func main() async throws {
        _ = NSApplication.shared
        _ = NSScreen.main
        let args = CommandLine.arguments
        let pid = pid_t(args[1])!
        let width = Double(args[2])!
        let height = Double(args[3])!
        let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
        let matches = content.windows.filter {
            $0.owningApplication?.processID == pid && abs($0.frame.width - width) < 1 && $0.frame.height >= height
        }
        guard matches.count == 1, let window = matches.first else {
            fputs("Expected one game window, got \(matches.map { $0.frame })\n", stderr)
            throw CaptureError.windowNotFound
        }
        guard window.frame.height - height < 100 else { throw CaptureError.invalidGeometry }
        let filter = SCContentFilter(desktopIndependentWindow: window)
        let config = SCStreamConfiguration()
        config.width = 1920
        config.height = 1080
        config.minimumFrameInterval = CMTime(value: 1, timescale: 60)
        config.queueDepth = 5
        config.showsCursor = false
        config.ignoreShadowsSingleWindow = true
        config.ignoreGlobalClipSingleWindow = true
        config.pixelFormat = kCVPixelFormatType_32BGRA

        let output = try WindowWriter(path: args[4])
        let stream = SCStream(filter: filter, configuration: config, delegate: nil)
        try stream.addStreamOutput(output, type: .screen, sampleHandlerQueue: output.queue)
        try await stream.startCapture()
        _ = await Task.detached { readLine() }.value
        try await stream.stopCapture()
        try await output.finish()
    }
}
