import { Link } from "@tanstack/react-router";

type LogoProps = {
  className?: string;
};

export function Logo({ className = "" }: LogoProps) {
  return (
    <Link to="/dashboard" className={`inline-flex items-center gap-2 w-auto ${className}`}>
      <img
        src="/logo-akkarya.png"
        alt="AKKarya"
        className="h-7 w-auto rounded-md object-contain"
      />
      <span className="font-bold text-base tracking-tight text-foreground">
        AKKarya
      </span>
    </Link>
  );
}
