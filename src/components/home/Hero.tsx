export default function Hero() {
  return (
    <section className="relative h-[calc(100svh-4.5rem)] w-full overflow-hidden bg-[#040e1c]">
      <iframe
        src="/earth-mars/index.html"
        title="可交互的三维地球"
        className="absolute inset-0 h-full w-full border-0"
        loading="eager"
      />
    </section>
  );
}
