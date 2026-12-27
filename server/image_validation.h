#pragma once

#include <climits>
#include <cstring>
#include <string>

#include <stb_image.h>
#include <webp/decode.h>

namespace image_validation {

inline bool matchesContentType(
    const std::string& content,
    const std::string& contentType
) {
    if (content.empty() || content.size() > INT_MAX) return false;

    const auto* bytes = reinterpret_cast<const stbi_uc*>(content.data());
    const int length = static_cast<int>(content.size());
    bool hasMatchingSignature = false;
    bool hasEndMarker = false;

    if (contentType == "image/jpeg") {
        hasMatchingSignature = content.size() >= 3 &&
            bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF;
        hasEndMarker = content.rfind(std::string("\xFF\xD9", 2)) != std::string::npos;
    } else if (contentType == "image/png") {
        static const unsigned char pngSignature[] = {
            0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A
        };
        hasMatchingSignature = content.size() >= sizeof(pngSignature) &&
            std::memcmp(bytes, pngSignature, sizeof(pngSignature)) == 0;
        const auto iend = content.rfind("IEND");
        hasEndMarker = iend != std::string::npos &&
            iend >= 4 &&
            iend + 8 <= content.size() &&
            content.compare(iend - 4, 4, "\0\0\0\0", 4) == 0 &&
            content.compare(iend + 4, 4, "\xAE\x42\x60\x82", 4) == 0;
    } else if (contentType == "image/gif") {
        hasMatchingSignature = content.size() >= 6 &&
            (content.compare(0, 6, "GIF87a") == 0 ||
             content.compare(0, 6, "GIF89a") == 0);
        const auto gifEnd = content.find_last_not_of('\0');
        hasEndMarker = gifEnd != std::string::npos && content[gifEnd] == ';';
    } else if (contentType == "image/webp") {
        hasMatchingSignature = content.size() >= 12 &&
            content.compare(0, 4, "RIFF") == 0 &&
            content.compare(8, 4, "WEBP") == 0;
    }

    if (!hasMatchingSignature) return false;

    if (contentType == "image/webp") {
        WebPBitstreamFeatures features;
        if (WebPGetFeatures(
                reinterpret_cast<const uint8_t*>(content.data()),
                content.size(),
                &features
            ) != VP8_STATUS_OK ||
            features.width <= 0 || features.height <= 0) {
            return false;
        }

        int width = 0;
        int height = 0;
        uint8_t* decoded = WebPDecodeRGBA(
            reinterpret_cast<const uint8_t*>(content.data()),
            content.size(),
            &width,
            &height
        );
        const bool valid = decoded != nullptr && width > 0 && height > 0;
        WebPFree(decoded);
        return valid;
    }

    if (!hasEndMarker) return false;

    int width = 0;
    int height = 0;
    int channels = 0;

    if (contentType == "image/gif") {
        int frameCount = 0;
        int* delays = nullptr;
        stbi_uc* decoded = stbi_load_gif_from_memory(
            bytes, length, &delays, &width, &height, &frameCount, &channels, 0
        );
        const bool valid = decoded != nullptr && frameCount > 0;
        stbi_image_free(decoded);
        stbi_image_free(delays);
        return valid;
    }

    stbi_uc* decoded = stbi_load_from_memory(
        bytes, length, &width, &height, &channels, 0
    );
    const bool valid = decoded != nullptr && width > 0 && height > 0;
    stbi_image_free(decoded);
    return valid;
}

}  // namespace image_validation
