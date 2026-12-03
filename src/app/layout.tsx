import type { Metadata } from "next";
import { ConfirmHost } from "@/components/confirm";
import { PhotoHost } from "@/components/PhotoViewer";
import "./globals.css";

export const metadata: Metadata = {
  title: "LBI Vehicle Simulation",
  description: "Top-view vehicle movement simulation for route surveys",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        {children}
        <PhotoHost />
        <ConfirmHost />
      </body>
    </html>
  );
}
