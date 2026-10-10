/**
 * Prowling panther mark. Hand-authored silhouette — swap the paths here for
 * the exported artwork if you have the original vector; nothing else needs to
 * change, the auth panel just renders this component.
 */
export function Panther({
  className,
  style,
}: {
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <svg
      viewBox="0 0 480 360"
      className={className}
      style={style}
      role="img"
      aria-label="Pantera"
      fill="none"
    >
      {/* Tail — drawn first so the body overlaps its root */}
      <path
        d="M410 232 C 446 236 466 214 462 184 C 460 166 448 154 432 152 C 444 160 450 172 448 186 C 444 208 428 220 404 218 Z"
        fill="currentColor"
      />

      {/* Body: nose → forehead → ears → back → rump → hind leg → belly →
          front leg → chest → jaw → back to nose, as one closed silhouette. */}
      <path
        d="M38 170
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
           C 45 181 36 177 38 170 Z"
        fill="currentColor"
      />

      {/* Negative-space detailing, punched in the panel colour */}
      <g fill="var(--panther-bg, #0B1220)">
        {/* Eye */}
        <path d="M74 152 L 96 147 L 90 159 Z" />
        {/* Mouth line */}
        <path d="M42 174 L 78 172 L 78 176 L 43 178 Z" />
        {/* Shoulder slashes */}
        <path d="M186 196 C 202 186 220 180 238 178 L 236 186 C 218 189 202 195 189 203 Z" />
        <path d="M206 220 C 222 210 240 205 258 203 L 256 211 C 239 214 223 219 210 227 Z" />
        {/* Haunch slash */}
        <path d="M354 206 C 372 202 388 206 400 216 L 394 222 C 383 214 370 211 355 214 Z" />
        {/* Leg separation */}
        <path d="M231 300 C 235 282 243 268 254 258 L 259 263 C 249 272 242 285 239 301 Z" />
      </g>
    </svg>
  );
}
