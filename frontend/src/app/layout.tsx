import type { Metadata, Viewport } from "next";
import { ServiceWorkerSetup } from "../components/AppInstall";
import { Space_Grotesk, Geist_Mono, Public_Sans } from "next/font/google";
import "./globals.css";

const displayFont = Space_Grotesk({
  variable: "--font-display",
  subsets: ["latin"],
});

const deskFont = Public_Sans({
  variable: "--font-desk",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "The Dev Scales | Outreach desk",
  description: "Find real businesses in the UK, US and Canada, write a personal email to each, send from your Gmail and track replies.",
  applicationName: "The Dev Scales",
  appleWebApp: { capable: true, title: "Dev Scales", statusBarStyle: "default" },
  icons: { icon: "/favicon.ico", apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: "#23408F",
  // Lets the tab bar sit above the phone's gesture bar (safe-area insets).
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${displayFont.variable} ${deskFont.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <ServiceWorkerSetup />
        {children}
      </body>
    </html>
  );
}
