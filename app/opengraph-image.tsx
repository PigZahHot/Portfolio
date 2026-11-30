import { ImageResponse } from "next/og";

export const alt = "Carl Wayne Oliva | Interactive Space Portfolio";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Share-preview card shown when the link is posted on LinkedIn, Discord, Messenger, etc.
export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "0 90px",
          background: "radial-gradient(circle at 78% 45%, #3a2a12 0%, #0a0a10 38%, #040406 75%)",
          color: "#f4f4f5",
        }}
      >
        <div style={{ display: "flex", fontSize: 26, letterSpacing: 10, color: "#a1a1aa" }}>
          COLIVA-01 // SYS.PORTFOLIO
        </div>
        <div style={{ display: "flex", fontSize: 88, fontWeight: 700, marginTop: 28 }}>Carl Wayne Oliva</div>
        <div style={{ display: "flex", fontSize: 32, color: "#d4d4d8", marginTop: 14 }}>
          Full-Stack Developer & Computer Vision Engineer
        </div>
        <div style={{ display: "flex", fontSize: 26, color: "#71717a", marginTop: 40 }}>
          Explore my projects as moons orbiting an interactive solar system
        </div>
        <div
          style={{
            position: "absolute",
            right: 60,
            top: 230,
            width: 150,
            height: 150,
            borderRadius: 75,
            background: "radial-gradient(circle at 35% 35%, #fde68a, #f59e0b 55%, #b45309)",
            boxShadow: "0 0 90px 30px rgba(245,158,11,0.35)",
          }}
        />
      </div>
    ),
    { ...size },
  );
}
