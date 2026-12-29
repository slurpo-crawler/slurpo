// Experiment E2: macOS built-in text recognition (Vision framework). Prints JSON { path: text }.
// Usage: swift vision-ocr.swift <language, e.g. vi-VT> <image>...
import Foundation
import Vision
import ImageIO

var results: [String: String] = [:]
let args = Array(CommandLine.arguments.dropFirst())
let language = args[0]
for path in args.dropFirst() {
    guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil),
          let image = CGImageSourceCreateImageAtIndex(src, 0, nil) else { results[path] = ""; continue }
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.recognitionLanguages = [language]
    request.usesLanguageCorrection = true
    do { try VNImageRequestHandler(cgImage: image, options: [:]).perform([request]) } catch { results[path] = ""; continue }
    let lines = (request.results ?? [])
        .sorted { $0.boundingBox.maxY > $1.boundingBox.maxY }
        .compactMap { $0.topCandidates(1).first?.string }
    results[path] = lines.joined(separator: "\n")
}
let supported = (try? VNRecognizeTextRequest().supportedRecognitionLanguages()) ?? []
FileHandle.standardError.write("supported languages: \(supported.joined(separator: " "))\n".data(using: .utf8)!)
FileHandle.standardOutput.write(try! JSONSerialization.data(withJSONObject: results))
