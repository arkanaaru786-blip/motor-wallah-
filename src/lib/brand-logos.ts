/**
 * Brand logo map shared by the BUY rail, vehicle forms, homepage brand strip
 * and /all-brands page.
 *
 * Every entry points at a real file in src/assets/brands. Brands without a
 * local file return `undefined`, and callers show a text placeholder instead
 * of a broken image.
 */
import maruti from "@/assets/brands/maruti.svg";
import hyundai from "@/assets/brands/hyundai.png";
import tata from "@/assets/brands/tata.png";
import toyota from "@/assets/brands/toyota.png";
import mahindra from "@/assets/brands/mahindra.webp";
import honda from "@/assets/brands/honda.png";
import kia from "@/assets/brands/kia.png";
import mg from "@/assets/brands/mg.png";
import renault from "@/assets/brands/renault.png";
import skoda from "@/assets/brands/skoda.png";
import bmw from "@/assets/brands/bmw.png";
import mercedes from "@/assets/brands/mercedes-benz.png";
import bajaj from "@/assets/brands/bajaj.gif";
import tvs from "@/assets/brands/tvs.svg";
import eicher from "@/assets/brands/eicher.png";
import force from "@/assets/brands/force-motors.png";
import ford from "@/assets/brands/ford.svg";
import hero from "@/assets/brands/hero.svg";
import royalEnfield from "@/assets/brands/royal-enfield.svg";
import yamaha from "@/assets/brands/yamaha.svg";
import suzuki from "@/assets/brands/suzuki.svg";
import piaggio from "@/assets/brands/piaggio.svg";
import ola from "@/assets/brands/ola.svg";
import johnDeere from "@/assets/brands/john-deere.svg";
import newHolland from "@/assets/brands/new-holland.png";
import sonalika from "@/assets/brands/sonalika.png";
import masseyFerguson from "@/assets/brands/massey-ferguson.png";
import swaraj from "@/assets/brands/swaraj.png";
import bharatbenz from "@/assets/brands/bharatbenz.jpg";
import ashokLeyland from "@/assets/brands/ashok-leyland.jpg";
import atul from "@/assets/brands/atul.jpg";
import khalsaEv from "@/assets/brands/khalsa-ev.svg";
import allFineEv from "@/assets/brands/all-fine-ev.svg";

/** Keyed by base brand name (parentheticals and Buses/Trucks suffix stripped). */
export const BRAND_LOGOS: Record<string, string> = {
  "Maruti Suzuki": maruti,
  Hyundai: hyundai,
  Tata: tata,
  "Tata Motors": tata,
  Mahindra: mahindra,
  Toyota: toyota,
  Kia: kia,
  Honda: honda,
  Renault: renault,
  Skoda: skoda,
  Škoda: skoda,
  BMW: bmw,
  "Mercedes-Benz": mercedes,
  MG: mg,
  Bajaj: bajaj,
  TVS: tvs,
  Hero: hero,
  "Royal Enfield": royalEnfield,
  Yamaha: yamaha,
  Suzuki: suzuki,
  "Ola Electric": ola,
  Piaggio: piaggio,
  "Ashok Leyland": ashokLeyland,
  Eicher: eicher,
  BharatBenz: bharatbenz,
  "Force Motors": force,
  Force: force,
  Ford: ford,
  Swaraj: swaraj,
  "John Deere": johnDeere,
  "Massey Ferguson": masseyFerguson,
  "New Holland": newHolland,
  Sonalika: sonalika,
  Atul: atul,
  "Atul Auto": atul,
  "Khalsa EV": khalsaEv,
  "All Fine EV": allFineEv,
};

const normalizeBrand = (name: string) =>
  name
    .replace(/\s*\(.*?\)\s*/g, " ")
    .replace(/\b(Buses|Trucks)\b/g, "")
    .trim();

/** Logo asset for a brand name, or undefined when no local logo exists. */
export const logoForBrand = (brand: string): string | undefined =>
  BRAND_LOGOS[brand] ?? BRAND_LOGOS[normalizeBrand(brand)];

export const hasLogoForBrand = (brand: string): boolean => Boolean(logoForBrand(brand));

/** Display name used by text placeholders (drops "(SCV)", "Buses" etc.). */
export const brandDisplayName = (brand: string) =>
  brand
    .replace(/\s*\(.*?\)\s*/g, "")
    .replace("Buses", "")
    .trim();
