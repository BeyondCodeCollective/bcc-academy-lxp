import { Space_Mono } from "next/font/google";

// wearebcc.org's mono face for labels and nav. Not preloaded: only BCC events
// pages use it, and the face is requested the first time one renders.
const spaceMono = Space_Mono({ weight: ["400", "700"], subsets: ["latin"], display: "swap", preload: false, variable: "--bcc-mono" });

export const bccFontClass = spaceMono.variable;
