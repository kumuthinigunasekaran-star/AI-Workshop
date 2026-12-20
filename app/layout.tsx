import type { ReactNode } from "react";
import "./globals.css";

export const metadata = { title: "ScholarScout", description: "Scholarships for engineering students in Tamil Nadu" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
