import { ImageResponse } from "next/og";
import { getMogChallengeById } from "@/lib/challenges";
import { getScoreBarGradient, tenScaleToPercentIndex } from "@/lib/psl-engine";

export const runtime = "nodejs";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Free PSL Ratings — Mog Challenge Scorecard";

export default async function ChallengeOpenGraphImage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { id } = await params;
  const challenge = await getMogChallengeById(id);

  const name = challenge?.challengerName || "Challenger";
  const score10 = challenge?.score10 ?? 6.2;
  const pctIndex = tenScaleToPercentIndex(score10);
  const tierLabel = challenge?.tierLabel || "HTN";
  const isPro = Boolean(challenge?.isPro);
  const modeLabel =
    challenge?.scaleMode === "feminine" ? "Femininity" : "Masculinity";

  const bars = [
    {
      label: "Harmony",
      score: challenge?.categories.harmony ?? score10,
    },
    {
      label: modeLabel,
      score: challenge?.categories.dimorphism ?? score10,
    },
    {
      label: "Angularity",
      score: challenge?.categories.angularity ?? score10,
    },
    {
      label: "Miscellaneous",
      score: challenge?.categories.miscellaneous ?? score10,
    },
  ];

  return new ImageResponse(
    (
      <div
        style={{
          width: "1200px",
          height: "630px",
          display: "flex",
          padding: "28px",
          background: "#07080B",
          fontFamily: "sans-serif",
          color: "#FAFAFA",
        }}
      >
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            borderRadius: "28px",
            border: isPro
              ? "2px solid #D4AF37"
              : "1.5px solid rgba(212, 175, 55, 0.45)",
            background:
              "linear-gradient(135deg, #0E1016 0%, #090A0E 55%, #12100B 100%)",
            padding: "36px 44px",
          }}
        >
          {/* Top Brand + Verified Row */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              width: "100%",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: "52px",
                  height: "52px",
                  borderRadius: "14px",
                  border: "1.5px solid rgba(212, 175, 55, 0.7)",
                  background: "#121318",
                  color: "#F6D365",
                  fontSize: "20px",
                  fontWeight: 800,
                  letterSpacing: "1px",
                }}
              >
                FPR
              </div>
              <div style={{ display: "flex", flexDirection: "column" }}>
                <span
                  style={{
                    fontSize: "26px",
                    fontWeight: 700,
                    color: "#FFFFFF",
                  }}
                >
                  Free PSL Ratings
                </span>
                <span
                  style={{
                    fontSize: "14px",
                    color: "#A1A1AA",
                    letterSpacing: "1.5px",
                  }}
                >
                  HYBRID VISION AI · 478 3D LANDMARKS
                </span>
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  borderRadius: "9999px",
                  border: "1.5px solid #D4AF37",
                  background: isPro
                    ? "linear-gradient(90deg, #F6D365 0%, #D4AF37 100%)"
                    : "rgba(212, 175, 55, 0.14)",
                  color: isPro ? "#090A0E" : "#F6D365",
                  padding: "8px 18px",
                  fontSize: "15px",
                  fontWeight: 800,
                  letterSpacing: "1.4px",
                }}
              >
                {isPro ? "VERIFIED · FPR+ PRO" : "VERIFIED BY FPR"}
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  borderRadius: "9999px",
                  border: "1px solid rgba(255, 255, 255, 0.18)",
                  background: "rgba(255, 255, 255, 0.06)",
                  color: "#F4F4F5",
                  padding: "8px 18px",
                  fontSize: "16px",
                  fontWeight: 700,
                }}
              >
                {tierLabel}
              </div>
            </div>
          </div>

          {/* Center Split: Hero Score + 4 Pillars */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "44px",
              width: "100%",
            }}
          >
            {/* Left Hero Block */}
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                width: "48%",
                borderRadius: "22px",
                border: "1px solid rgba(212, 175, 55, 0.28)",
                background: "rgba(255, 255, 255, 0.03)",
                padding: "28px 32px",
              }}
            >
              <span
                style={{
                  fontSize: "15px",
                  fontWeight: 700,
                  letterSpacing: "2px",
                  color: "#D4AF37",
                  textTransform: "uppercase",
                }}
              >
                CHALLENGE FROM {name.toUpperCase()}
              </span>

              <div
                style={{
                  display: "flex",
                  alignItems: "baseline",
                  gap: "12px",
                  marginTop: "12px",
                }}
              >
                <span
                  style={{
                    fontSize: "96px",
                    fontWeight: 800,
                    lineHeight: 1,
                    color: "#F6D365",
                  }}
                >
                  {score10.toFixed(1)}
                </span>
                <span
                  style={{
                    fontSize: "34px",
                    fontWeight: 600,
                    color: "#A1A1AA",
                  }}
                >
                  / 10
                </span>
              </div>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "14px",
                  marginTop: "18px",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    borderRadius: "10px",
                    border: "1px solid rgba(212, 175, 55, 0.45)",
                    background: "rgba(212, 175, 55, 0.14)",
                    padding: "8px 16px",
                    fontSize: "20px",
                    fontWeight: 700,
                    color: "#F6D365",
                  }}
                >
                  {pctIndex}% Index
                </div>
                {isPro && challenge ? (
                  <div
                    style={{
                      display: "flex",
                      borderRadius: "10px",
                      border: "1px solid rgba(16, 185, 129, 0.45)",
                      background: "rgba(16, 185, 129, 0.14)",
                      padding: "8px 16px",
                      fontSize: "20px",
                      fontWeight: 700,
                      color: "#6EE7B7",
                    }}
                  >
                    Top {Math.max(0.1, 100 - challenge.percentile).toFixed(1)}%
                  </div>
                ) : null}
              </div>
            </div>

            {/* Right 4-Pillar Bars */}
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "18px",
                width: "48%",
              }}
            >
              {bars.map((bar) => {
                const barPct = Math.min(
                  100,
                  Math.max(6, tenScaleToPercentIndex(bar.score))
                );
                const [gStart, gEnd] = getScoreBarGradient(bar.score);
                return (
                  <div
                    key={bar.label}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "8px",
                      width: "100%",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        fontSize: "20px",
                        fontWeight: 600,
                      }}
                    >
                      <span style={{ color: "#E4E4E7" }}>{bar.label}</span>
                      <span style={{ color: "#F6D365", fontWeight: 700 }}>
                        {bar.score.toFixed(1)} / 10
                      </span>
                    </div>
                    <div
                      style={{
                        display: "flex",
                        width: "100%",
                        height: "14px",
                        borderRadius: "9999px",
                        background: "rgba(255, 255, 255, 0.1)",
                        overflow: "hidden",
                      }}
                    >
                      <div
                        style={{
                          width: `${barPct}%`,
                          height: "14px",
                          borderRadius: "9999px",
                          background: `linear-gradient(90deg, ${gStart}, ${gEnd})`,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Footer Prompt */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              borderTop: "1px solid rgba(255, 255, 255, 0.1)",
              paddingTop: "18px",
              fontSize: "20px",
            }}
          >
            <span style={{ fontWeight: 700, color: "#FFFFFF" }}>
              Think you mog {name}? Scan your face now →
            </span>
            <span style={{ color: "#D4AF37", fontWeight: 700 }}>
              freepslrating.com
            </span>
          </div>
        </div>
      </div>
    ),
    { ...size }
  );
}
