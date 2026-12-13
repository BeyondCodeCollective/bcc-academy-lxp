import { ImageResponse } from "next/og";
import { headers } from "next/headers";
import { brandForHeaders } from "@/lib/programs/brand";

export const size = { width: 32, height: 32 };
export const contentType = "image/png";

export default async function Icon() {
  const bgc = brandForHeaders(await headers()) === "bgc";
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: bgc ? "#FF4B00" : "#E4F800",
          borderRadius: "4px",
        }}
      >
        <span
          style={{
            fontSize: "18px",
            fontWeight: 900,
            color: "#0A0A0A",
            letterSpacing: "-1px",
            lineHeight: 1,
          }}
        >
          {bgc ? "B" : "[ ]"}
        </span>
      </div>
    ),
    { ...size }
  );
}
