import type { Metadata } from "next";
import { Fraunces, Geist, Geist_Mono } from "next/font/google";
import { GiftScoutDemo } from "@/components/luxor/gift-scout-demo";

const display = Fraunces({ subsets: ["latin"], weight: "700" });
const geist = Geist({ subsets: ["latin"] });
const geistMono = Geist_Mono({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Luxor Gift Scout | Santa Protocol",
  description: "Run the Santa Protocol Gift Scout inside a Luxor Agent Cloud sandbox."
};

export default function LuxorPage() {
  return (
    <main
      className={`${geist.className} min-h-screen bg-snow text-ink`}
      style={{
        backgroundImage: "radial-gradient(rgba(17, 17, 17, 0.075) 1px, transparent 1px)",
        backgroundSize: "16px 16px"
      }}
    >
      <div className="mx-auto max-w-[1120px] px-5 py-8 sm:px-8 sm:py-12 lg:px-10">
        <header className="mb-8 border-b border-line pb-6 sm:mb-10">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className={`${display.className} text-sm uppercase tracking-normal text-red-signal`}>Santa Protocol</p>
              <h1 className="mt-3 max-w-3xl text-4xl font-semibold tracking-[-0.02em] text-ink sm:text-5xl">
                Gift Scout gets its own computer.
              </h1>
            </div>
            <div className={`${display.className} rounded-full border border-line bg-white px-4 py-2 text-xs uppercase text-neutral-600`}>
              Luxor power-up
            </div>
          </div>
          <p className="mt-4 max-w-2xl text-base leading-7 text-neutral-600">
            One wish profile in, one isolated cloud sandbox, one fixed search script, three gift listings back. If anything
            fails, the agent names the first failed step rather than papering over it.
          </p>
        </header>

        <GiftScoutDemo dotoClassName={display.className} monoClassName={geistMono.className} />
      </div>
    </main>
  );
}
