import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "MyRestaurant · QR Table Ordering & Admin",
  description: "Scan, order, and pay from your table",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh bg-[#0f0b1a] text-white antialiased">
        {children}
      </body>
    </html>
  );
}