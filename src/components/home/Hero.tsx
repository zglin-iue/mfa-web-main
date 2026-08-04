'use client';

export default function Hero() {
  return (
    <section className="relative w-full h-screen min-h-[600px] overflow-hidden font-inter pt-[4.5rem]">
      {/* Background video — full cover, no overlay */}
      <video
        className="absolute inset-0 w-full h-full object-cover"
        autoPlay
        muted
        loop
        playsInline
        src="/video/hero.mp4"
      />

      {/* Hero content */}
      <div className="relative z-10 px-6 md:px-12 lg:px-16 mt-8 md:mt-16 lg:mt-24 max-w-7xl">
        <h1 className="font-recoleta text-[#0E7824] leading-[1.05] tracking-tight text-[56px] sm:text-7xl md:text-8xl lg:text-[128px]">
          Tracing the
          <br />
          transformation
        </h1>

        <p className="mt-6 md:mt-8 text-[#2D2D2F] font-inter text-base md:text-lg leading-[1.5] whitespace-nowrap">
          &quot;Nothing is lost, nothing is created, everything is transformed.&quot;
        </p>
      </div>
    </section>
  );
}
