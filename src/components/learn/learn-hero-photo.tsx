import Image from "next/image";

// Hero photo for the Learn page: the Code Along hosts on set. Frame styling lives under [data-learn-photo] in globals.css.
export function LearnHeroPhoto() {
  return (
    <div data-learn-photo>
      <Image
        src="/images/learn/code-along-hosts.jpg"
        alt="Destiney Williams and Daniel Ray on the Code Along set"
        width={1920}
        height={1080}
        quality={90}
        priority
        sizes="(min-width: 900px) 480px, calc(100vw - 48px)"
      />
    </div>
  );
}
