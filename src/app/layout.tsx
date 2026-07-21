import type { Metadata } from "next";
import "./globals.css";
import { ThemeProvider } from "@/components/providers/ThemeProvider";
import { DataProvider } from "@/components/providers/DataProvider";
import Navbar from "@/components/layout/Navbar";
import GlobalAssistantWidget from "@/components/layout/GlobalAssistantWidget";

export const metadata: Metadata = {
  title: "全球原材料碳溯源平台 | 可视化分析平台",
  description: "交互式全球原材料碳溯源可视化分析平台 — 从原材料开采到回收利用，覆盖20+国家的贸易路线分析",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" className="h-full antialiased">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@300;400;500;600;700&display=swap" rel="stylesheet" />
      </head>
      <body className="min-h-full flex flex-col">
        <ThemeProvider>
          <DataProvider>
            <Navbar />
            <main className="flex min-h-0 flex-1 flex-col">
              {children}
            </main>
            <GlobalAssistantWidget />
          </DataProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
