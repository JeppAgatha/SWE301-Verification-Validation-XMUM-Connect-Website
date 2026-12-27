#define STB_IMAGE_IMPLEMENTATION
#include "../../server/image_validation.h"

#include <cassert>
#include <cstdint>
#include <string>

#include <webp/encode.h>

std::string bytesFromBase64(const std::string& encoded) {
    static const std::string alphabet =
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    std::string bytes;
    uint32_t buffer = 0;
    int bits = -8;
    for (unsigned char c : encoded) {
        if (c == '=') break;
        size_t value = alphabet.find(static_cast<char>(c));
        assert(value != std::string::npos);
        buffer = (buffer << 6) | static_cast<uint32_t>(value);
        bits += 6;
        if (bits >= 0) {
            bytes.push_back(static_cast<char>((buffer >> bits) & 0xFF));
            bits -= 8;
        }
    }
    return bytes;
}

std::string bytesFromHex(const std::string& hex) {
    std::string bytes;
    for (size_t i = 0; i < hex.size(); i += 2) {
        bytes.push_back(static_cast<char>(
            std::stoi(hex.substr(i, 2), nullptr, 16)
        ));
    }
    return bytes;
}

int main() {
    const std::string png = bytesFromBase64(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAAXNSR0IArs4c6QAAAERlWElm"
        "TU0AKgAAAAgAAYdpAAQAAAABAAAAGgAAAAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAAAaAD"
        "AAQAAAABAAAAAQAAAAD5Ip3+AAAADUlEQVQIHWPY2BA8DQAFhQIbZ/nCxAAAAABJRU5ErkJg"
        "gg=="
    );
    const std::string jpeg = bytesFromBase64(
        "/9j/4AAQSkZJRgABAQAASABIAAD/4QBMRXhpZgAATU0AKgAAAAgAAYdpAAQAAAABAAAAGgAA"
        "AAAAA6ABAAMAAAABAAEAAKACAAQAAAABAAAAAaADAAQAAAABAAAAAQAAAAD/wAARCAABAAED"
        "ASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIE"
        "AwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRol"
        "JicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKT"
        "lJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx"
        "8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQD"
        "BAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcY"
        "GRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWmNkZWZnaGlqc3R1dnd4eHl6goOEhYaHiImK"
        "kpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq"
        "8vP09fb3+Pn6/9sAQwACAgICAgIDAgIDBQMDAwUGBQUFBQYIBgYGBgYICggICAgICAoKCgoK"
        "CgoKDAwMDAwMDg4ODg4PDw8PDw8PDw8P/9sAQwECAgIEBAQHBAQHEAsJCxAQEBAQEBAQEBAQ"
        "EBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQ/90ABAAB/9oADAMBAAIR"
        "AxEAPwD7oooor83P0Q//2Q=="
    );
    const std::string gif = bytesFromHex(
        "47494638396101000100800000000000ffffff21f90401000000002c"
        "00000000010001000002024401003b"
    );
    const std::string animatedGif = bytesFromHex(
        "47494638396101000100800000000000ffffff"
        "21f90401000000002c0000000001000100000202440100"
        "21f90401000000002c0000000001000100000202440100"
        "3b"
    );

    const uint8_t pixel[] = {255, 0, 0, 255};
    uint8_t* webpBytes = nullptr;
    const size_t webpSize = WebPEncodeLosslessRGBA(pixel, 1, 1, 4, &webpBytes);
    assert(webpSize > 0 && webpBytes != nullptr);
    const std::string webp(
        reinterpret_cast<const char*>(webpBytes), webpSize
    );
    WebPFree(webpBytes);

    assert(image_validation::matchesContentType(png, "image/png"));
    assert(image_validation::matchesContentType(jpeg, "image/jpeg"));
    assert(image_validation::matchesContentType(gif, "image/gif"));
    assert(image_validation::matchesContentType(animatedGif, "image/gif"));
    assert(image_validation::matchesContentType(webp, "image/webp"));
    assert(image_validation::matchesContentType(
        png + std::string(4096, '\0'), "image/png"
    ));

    assert(!image_validation::matchesContentType("", "image/png"));
    assert(!image_validation::matchesContentType("plain text", "image/png"));
    assert(!image_validation::matchesContentType(png, "image/jpeg"));
    assert(!image_validation::matchesContentType(webp, "image/png"));
    assert(!image_validation::matchesContentType("RIFFxxxxWEBPbroken", "image/webp"));
    assert(!image_validation::matchesContentType(
        png.substr(0, png.size() - 12), "image/png"
    ));

    std::string corruptedPng = png;
    const auto idat = corruptedPng.find("IDAT");
    assert(idat != std::string::npos && idat + 6 < corruptedPng.size());
    corruptedPng[idat + 6] ^= 0xFF;
    assert(!image_validation::matchesContentType(corruptedPng, "image/png"));
}
