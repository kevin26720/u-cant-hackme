/**
 * Builds a data-URI SVG of the hand-drawn panther silhouette (same paths as
 * `panther.tsx`), for feeding into <PantherMatrix> as its `src` image. The
 * matrix effect needs a rasterizable image to sample luminance from — an SVG
 * data URI works fine as a drawImage() source and keeps this in sync with
 * the flat <Panther> mark without duplicating the path data by hand.
 *
 * Swap point: once real artwork exists (the Figma export), point
 * PantherMatrix at that file's URL instead of calling this function — no
 * other change needed.
 */
export function pantherSvgDataUri(fg: string, bg: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 360">
    <rect width="480" height="360" fill="${bg}" />
    <path d="M410 232 C 446 236 466 214 462 184 C 460 166 448 154 432 152 C 444 160 450 172 448 186 C 444 208 428 220 404 218 Z" fill="${fg}" />
    <path d="M38 170
       C 30 161 35 147 51 144
       C 61 129 77 121 93 127
       L 97 101 L 115 127
       L 127 103 L 141 133
       C 169 139 187 151 199 169
       C 233 151 269 143 307 147
       C 349 151 381 163 403 185
       C 419 201 423 223 417 243
       L 411 299
       C 409 315 401 325 393 329
       L 357 331
       C 351 325 353 315 359 309
       C 367 295 369 273 363 257
       C 331 267 291 267 259 261
       C 241 275 229 295 227 315
       L 219 329
       L 187 329
       C 181 321 185 309 191 301
       C 197 281 201 261 197 243
       C 177 235 159 221 147 203
       C 131 189 113 181 93 179
       L 61 181
       C 45 181 36 177 38 170 Z" fill="${fg}" />
    <g fill="${bg}">
      <path d="M74 152 L 96 147 L 90 159 Z" />
      <path d="M42 174 L 78 172 L 78 176 L 43 178 Z" />
      <path d="M186 196 C 202 186 220 180 238 178 L 236 186 C 218 189 202 195 189 203 Z" />
      <path d="M206 220 C 222 210 240 205 258 203 L 256 211 C 239 214 223 219 210 227 Z" />
      <path d="M354 206 C 372 202 388 206 400 216 L 394 222 C 383 214 370 211 355 214 Z" />
      <path d="M231 300 C 235 282 243 268 254 258 L 259 263 C 249 272 242 285 239 301 Z" />
    </g>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
