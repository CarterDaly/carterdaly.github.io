/**
 * Hero — East River Bridge Sunrise
 * A suspension bridge at sunrise set in dense ASCII behind the masthead,
 * opening from the horizon as the sun clears the skyline. The renderer lives
 * in ./eastRiverBridge; this file owns the type and hands the renderer the
 * copy's line boxes so the art thins behind them at every viewport.
 * Ambient only — the site's own cursor layer stays in charge.
 *
 * The copy works as three parts: the headline (role and value), one plain
 * first-person line (who, where, what he's looking for), and a single next
 * action, a preview of the latest project.
 */
import React, { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { mountEastRiverBridge, type Glyph } from "./eastRiverBridge";
import { latestProject } from "../../data/latestProject";

const EASE = [0.16, 1, 0.3, 1] as const;
// Emissive light: the sun, lamps and river glitter bloom (./bridgeLight).
// false restores the flat ASCII version exactly.
const LIGHT = true;
// Darkest step of the page's brightness ramp: hero #0b0b0b → output #0f0f0f
// → about #121212, all sharing the grain-panel surface. The canvas stays
// transparent so the grain reads through.
const BG = "#0b0b0b";
// The next action arrives at the visitor's second second on the site, once
// the masthead has landed and been read
const NEXT_AT = 2; // s after navigation start

function MaskLine({
  children,
  delay,
  rm,
}: {
  children: React.ReactNode;
  delay: number;
  rm: boolean;
}) {
  return (
    <span className="block overflow-hidden py-[0.1em] -my-[0.1em]">
      <motion.span
        className="block"
        initial={rm ? false : { y: "115%" }}
        animate={{ y: 0 }}
        transition={{ duration: 1.05, delay, ease: EASE }}
      >
        {children}
      </motion.span>
    </span>
  );
}

function LatestProject({ rm }: { rm: boolean }) {
  // Timed from navigation start, not from hydration, so it lands at 2 s
  // however long the page took to wake up
  const [delay] = useState(() => Math.max(0, NEXT_AT - performance.now() / 1000));
  const { title, summary, href, image } = latestProject;
  return (
    <motion.a
      href={href}
      className="next-card group"
      initial={rm ? { opacity: 0 } : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: rm ? 0.3 : 0.9, delay, ease: EASE }}
    >
      <span className="next-card__thumb">
        {image ? <img src={image} alt="" /> : <span className="next-card__blank" />}
      </span>
      <span className="next-card__body">
        <span className="next-card__kicker">Latest project</span>
        <span className="next-card__title">{title}</span>
        <span className="next-card__summary">{summary}</span>
      </span>
      <span className="next-card__arrow" aria-hidden="true">↗</span>
    </motion.a>
  );
}

export function HeroField() {
  const rm = !!useReducedMotion();
  const sectionRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const glowRef = useRef<HTMLCanvasElement>(null);
  const h1Ref = useRef<HTMLHeadingElement>(null);
  const copyRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const section = sectionRef.current;
    const canvas = canvasRef.current;
    if (!section || !canvas) return;
    return mountEastRiverBridge(section, canvas, {
      reducedMotion: rm,
      glowCanvas: LIGHT ? glowRef.current : null,
      textGlyphs: () => {
        const s = section.getBoundingClientRect();
        const glyphs: Glyph[] = [];
        const probe = document.createElement("canvas").getContext("2d")!;
        const range = document.createRange();
        // Every character, positioned where the browser laid it out, so the
        // renderer can trace the real letterforms. Lines may still be
        // mid-entrance, so their translate is taken out to match where they
        // come to rest.
        const collect = (el: Element | null) => {
          if (!el) return;
          const cs = getComputedStyle(el);
          const dy = cs.transform && cs.transform !== "none" ? new DOMMatrixReadOnly(cs.transform).m42 : 0;
          const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
          probe.font = font;
          const ascent = probe.measureText("H").fontBoundingBoxAscent;
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const text = node.textContent ?? "";
            for (let k = 0; k < text.length; k++) {
              if (/\s/.test(text[k])) continue;
              range.setStart(node, k);
              range.setEnd(node, k + 1);
              const r = range.getClientRects()[0];
              if (!r) continue;
              const top = r.top - s.top - dy;
              glyphs.push({
                ch: text[k],
                font,
                size: parseFloat(cs.fontSize),
                left: r.left - s.left,
                right: r.right - s.left,
                top,
                bottom: r.bottom - s.top - dy,
                // The text box's top is the font's ascent line
                baseline: top + (Number.isFinite(ascent) ? ascent : r.height * 0.8),
              });
            }
          }
        };
        h1Ref.current?.querySelectorAll(":scope > span > span").forEach(collect);
        collect(copyRef.current);
        return glyphs;
      },
    });
  }, [rm]);

  return (
    <section
      ref={sectionRef}
      id="top"
      // Fill exactly the space below the sticky in-flow <Header/> so header +
      // hero equal one viewport. The header is built from rem padding
      // (py-3 md:py-3.5) + rem type, so its height scales with the root
      // font-size; expressing the offset in rem (≈43px / 47px at the 16px
      // baseline) keeps header + hero == one viewport at every scale. Keep in
      // sync with Header.astro if its padding changes.
      className="grain-panel relative min-h-[calc(100svh-2.6875rem)] md:min-h-[calc(100svh-2.9375rem)] flex flex-col overflow-hidden cursor-default"
      style={
        {
          background: BG,
          // grain-panel's default soft-light blend goes invisible on a
          // near-black base; screen keeps the bright speckles carrying at
          // roughly the About section's subtlety.
          "--grain-opacity": 0.15,
          "--grain-blend": "screen",
          "--grain-filter": "brightness(0.35)",
        } as React.CSSProperties
      }
    >
      <canvas ref={canvasRef} className="absolute inset-0" aria-hidden="true" />
      {LIGHT && (
        // Screened over the glyphs: black adds nothing, light brightens
        <canvas ref={glowRef} className="absolute inset-0 mix-blend-screen" aria-hidden="true" />
      )}

      <div className="max-grid w-full relative z-10 flex-1 flex flex-col justify-center px-6 sm:px-10 md:px-12 lg:px-16 pt-28 pb-24 [@media(max-height:500px)]:py-5">
        <h1
          ref={h1Ref}
          style={{
            fontFamily: "var(--font-display)",
            // A full sentence now, so a touch smaller than the old slogan.
            // The floor keeps each line whole on phones (it only gives way
            // below ~358px wide);
            // the height term keeps all three parts above the fold on short
            // landscape screens.
            fontSize: "clamp(min(2.15rem, 9vw), min(5.4vw, 9.5svh), 5rem)",
            lineHeight: 1.02,
            letterSpacing: "-0.03em",
            color: "var(--color-text)",
            fontWeight: 500,
          }}
        >
          <MaskLine delay={0.45} rm={rm}>Data scientist</MaskLine>
          <MaskLine delay={0.58} rm={rm}>building actionable</MaskLine>
          <MaskLine delay={0.71} rm={rm}>forecasts.</MaskLine>
        </h1>

        <motion.p
          ref={copyRef}
          className="mt-8 [@media(max-height:500px)]:mt-5 text-[1.0625rem] leading-[1.6] font-medium max-w-[42rem] text-balance"
          // A step lighter than --color-muted: the hero's one line of
          // support sits over the art, so it needs more lift than body text
          style={{ color: "#c4c0b6" }}
          initial={rm ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, delay: 1.05, ease: EASE }}
        >
          Hi, I’m Carter. I’m based in the Salt Lake City area and looking for a full-time data science role.
        </motion.p>

        <LatestProject rm={rm} />
      </div>
    </section>
  );
}
