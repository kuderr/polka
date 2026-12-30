// Shared by the explicit timestamp action, clipboard collection and Markdown
// export. This is a conservative filter, not a way to prove a URL is public.
const privateField =
  /(?:^|[\s?&#;=])(?:key|api[_-]?key|clip|pass(?:word)?|secret|client[_-]?secret|(?:access[_-]?|refresh[_-]?|id[_-]?|session[_-]?)?token|auth(?:orization|[_-]?key)?|code|sig(?:nature)?|x-(?:amz|goog)-(?:signature|credential|security-token)|awsaccesskeyid|key-pair-id|hdnea|hdnts|jwt)\s*=\s*[^&#;\s]/i

/** @param {string} value */
export function containsAccessData(value, vimeo = false) {
  // Check each layer before decoding. A value may itself start with an
  // escaped delimiter. Decode ASCII even next to stray percent signs in titles.
  for (let pass = 0; pass <= 3; pass++) {
    if (
      privateField.test(value) ||
      /(?:password|пароль|access[_ -]?token|bearer)\s*[:= ]|^\s*secret\s*[:=]|-----BEGIN [\w ]*PRIVATE KEY/im.test(
        value
      ) ||
      /\b(?:api[ _-]?key|access[ _-]?token|password|token|secret)\s*:\s*\S{12,}|\bbearer\s+\S{8,}/i.test(
        value
      ) ||
      /\b(?:sk-|ghp_|github_pat_|xox[bp]-)\S{10,}|\b[a-f0-9]{64}\b|https?:\/\/[^/\s?#]+@/i.test(value) ||
      // Vimeo's unlisted links include a privacy hash after the ID or as "h".
      (vimeo && /[?&#]h=\S|vimeo\.com\/\d+\/[^/?#\s]/i.test(value))
    )
      return true
    if (!value.includes('%')) break
    const next = value.replace(/%(?:25)*([0-7][0-9a-f])/gi, (_, code) =>
      String.fromCharCode(parseInt(code, 16))
    )
    if (next === value) break
    value = next
  }
  return false
}
