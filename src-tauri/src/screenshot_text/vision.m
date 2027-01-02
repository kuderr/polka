// The bridge only accepts in-memory originals. It returns word boxes relative
// to the oriented image, with the origin at the top left like the viewer.
#import <Foundation/Foundation.h>
#import <ImageIO/ImageIO.h>
#import <Vision/Vision.h>

bool polka_vision_available(void) {
    if (@available(macOS 13.0, *)) return true;
    return false;
}

static CGImagePropertyOrientation orientation(NSData *data) {
    CGImageSourceRef image = CGImageSourceCreateWithData((__bridge CFDataRef)data, NULL);
    if (!image) return 0;
    NSDictionary *properties = nil;
    CFStringRef type = CGImageSourceGetType(image);
    if (type && (CFEqual(type, CFSTR("public.png")) || CFEqual(type, CFSTR("public.jpeg"))) &&
        CGImageSourceGetCount(image) == 1) {
        properties = CFBridgingRelease(CGImageSourceCopyPropertiesAtIndex(image, 0, NULL));
    }
    CFRelease(image);
    NSUInteger width = [properties[(__bridge NSString *)kCGImagePropertyPixelWidth] unsignedIntegerValue];
    NSUInteger height = [properties[(__bridge NSString *)kCGImagePropertyPixelHeight] unsignedIntegerValue];
    if (!width || !height || width > 8192 || height > 8192 || width * height > 16000000) return 0;
    NSUInteger value = [properties[(__bridge NSString *)kCGImagePropertyOrientation] unsignedIntegerValue];
    return value >= 1 && value <= 8 ? (CGImagePropertyOrientation)value : kCGImagePropertyOrientationUp;
}

static NSData *recognize(NSData *data) API_AVAILABLE(macos(13.0)) {
    CGImagePropertyOrientation up = orientation(data);
    if (!up) return nil;

    VNRecognizeTextRequest *request = [VNRecognizeTextRequest new];
    request.revision = VNRecognizeTextRequestRevision3;
    request.recognitionLevel = VNRequestTextRecognitionLevelAccurate;
    NSArray *supported = [request supportedRecognitionLanguagesAndReturnError:NULL];
    if (![supported containsObject:@"en-US"] || ![supported containsObject:@"ru-RU"]) return nil;
    request.recognitionLanguages = @[@"en-US", @"ru-RU"];
    VNImageRequestHandler *handler = [[VNImageRequestHandler alloc] initWithData:data orientation:up options:@{}];
    if (![handler performRequests:@[request] error:NULL]) return nil;

    NSRegularExpression *words = [NSRegularExpression regularExpressionWithPattern:@"\\S+" options:0 error:NULL];
    NSMutableArray *results = [NSMutableArray new];
    for (VNRecognizedTextObservation *line in request.results) {
        VNRecognizedText *candidate = [line topCandidates:1].firstObject;
        NSString *text = candidate.string;
        if (!text.length) continue;
        for (NSTextCheckingResult *word in [words matchesInString:text options:0 range:NSMakeRange(0, text.length)]) {
            if (results.count >= 1024 || word.range.length > 512) return nil;
            VNRectangleObservation *location = [candidate boundingBoxForRange:word.range error:NULL];
            CGRect rect = CGRectIntersection(location ? location.boundingBox : line.boundingBox,
                                             CGRectMake(0, 0, 1, 1));
            if (CGRectIsEmpty(rect)) continue;
            [results addObject:@{
                @"text": [text substringWithRange:word.range],
                @"x": @(CGRectGetMinX(rect)), @"y": @(1 - CGRectGetMaxY(rect)),
                @"width": @(rect.size.width), @"height": @(rect.size.height)
            }];
        }
    }
    return [NSJSONSerialization dataWithJSONObject:results options:0 error:NULL];
}

// Borrow both buffers only for the synchronous request. Never pass an
// Objective-C exception, framework diagnostic or source text to a log.
size_t polka_vision_words(const uint8_t *input, size_t length, uint8_t *output, size_t capacity) {
    @autoreleasepool {
        @try {
            if (@available(macOS 13.0, *)) {
                NSData *data = [NSData dataWithBytesNoCopy:(void *)input length:length freeWhenDone:NO];
                NSData *json = recognize(data);
                if (json.length && json.length <= capacity) {
                    [json getBytes:output length:json.length];
                    return json.length;
                }
            }
        } @catch (NSException *exception) {
            return 0;
        }
    }
    return 0;
}
