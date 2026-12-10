import React, { useEffect, useRef, useState } from "react";

const slides = [
  {
    video: "/video/hero-car.mp4",
    title: "Trova la tua prossima auto.",
    subtitle: "Oppure vendila in pochi minuti.",
  },
  {
    video: "/video/hero-inspection.mp4",
    title: "Ogni auto viene verificata.",
    subtitle: "Perizie professionali. Più trasparenza. Meno sorprese.",
  },
  {
    video: "/video/hero-qrcode.mp4",
    title: "La tua auto non aspetta il compratore. Lo trova.",
    subtitle: "Ogni scansione è una nuova opportunità di vendita.",
  },
  {
    video: "/video/hero-handover.mp4",
    title: "Compra con tranquillità.",
    subtitle: "Ascari ti accompagna fino alla conclusione della vendita.",
  },
];

export default function HomeHeroCarousel() {
  const [active, setActive] = useState(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const activeSlide = slides[active];

  useEffect(() => {
    const timer = window.setInterval(() => {
      setActive((prev) => (prev + 1) % slides.length);
    }, 5000);

    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const onVisibilityChange = () => {
      const video = videoRef.current;
      if (!video) return;

      if (document.hidden) {
        video.pause();
      } else {
        void video.play().catch(() => undefined);
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  return (
    <section className="home-hero-carousel">
      <div className="home-hero-slide active" key={activeSlide.video}>
        <video
          ref={videoRef}
          src={activeSlide.video}
          autoPlay
          muted
          loop
          playsInline
          preload="metadata"
          className="home-hero-video"
        />

        <div className="home-hero-overlay" />

        <div className="home-hero-content">
          <span className="home-hero-kicker">ASCARI</span>
          <h1>{activeSlide.title}</h1>
          <p>{activeSlide.subtitle}</p>
        </div>
      </div>

      <div className="home-hero-indicators">
        {slides.map((_, index) => (
          <button
            key={index}
            type="button"
            className={`home-hero-indicator ${index === active ? "active" : ""}`}
            onClick={() => setActive(index)}
            aria-label={`Vai alla slide ${index + 1}`}
          >
            <span />
          </button>
        ))}
      </div>
    </section>
  );
}
