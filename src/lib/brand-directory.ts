/**
 * One brand directory for the homepage strip and the /all-brands page.
 *
 * Every logo is an existing project asset. The `category` field is the BUY
 * catalogue category the brand opens, so a truck brand never lands on cars.
 */
import type { BuyCategoryId } from "@/lib/buy-catalog";

import maruti from "@/assets/brands/maruti.svg";
import hyundai from "@/assets/brands/hyundai.png";
import tata from "@/assets/brands/tata.png";
import mahindra from "@/assets/brands/mahindra.webp";
import toyota from "@/assets/brands/toyota.png";
import kia from "@/assets/brands/kia.png";
import mg from "@/assets/brands/mg.png";
import skoda from "@/assets/brands/skoda.png";
import bmw from "@/assets/brands/bmw.png";
import mercedes from "@/assets/brands/mercedes-benz.png";
import renault from "@/assets/brands/renault.png";
import ford from "@/assets/brands/ford.svg";
import honda from "@/assets/brands/honda.png";
import hero from "@/assets/brands/hero.svg";
import tvs from "@/assets/brands/tvs.svg";
import bajaj from "@/assets/brands/bajaj.gif";
import royalEnfield from "@/assets/brands/royal-enfield.svg";
import yamaha from "@/assets/brands/yamaha.svg";
import ola from "@/assets/brands/ola.svg";
import piaggio from "@/assets/brands/piaggio.svg";
import ashokLeyland from "@/assets/brands/ashok-leyland.jpg";
import eicher from "@/assets/brands/eicher.png";
import bharatbenz from "@/assets/brands/bharatbenz.jpg";
import forceMotors from "@/assets/brands/force-motors.png";
import swaraj from "@/assets/brands/swaraj.png";
import johnDeere from "@/assets/brands/john-deere.svg";
import masseyFerguson from "@/assets/brands/massey-ferguson.png";
import newHolland from "@/assets/brands/new-holland.png";
import sonalika from "@/assets/brands/sonalika.png";

export type BrandGroupId = "cars" | "bikes" | "commercial" | "tractors" | "three-wheelers";

export type BrandEntry = {
  name: string;
  logo: string;
  group: BrandGroupId;
  category: BuyCategoryId;
};

export const BRAND_GROUPS: { id: BrandGroupId; label: string; blurb: string }[] = [
  { id: "cars", label: "Car Brands", blurb: "Hatchbacks, sedans and SUVs." },
  { id: "bikes", label: "Bike & Scooter Brands", blurb: "Motorcycles, scooters and EVs." },
  { id: "commercial", label: "Truck & Commercial Brands", blurb: "Trucks, SCV and buses." },
  { id: "three-wheelers", label: "3-Wheeler Brands", blurb: "Passenger and cargo autos." },
  { id: "tractors", label: "Tractor Brands", blurb: "Farm and haulage tractors." },
];

export const BRANDS: BrandEntry[] = [
  { name: "Maruti Suzuki", logo: maruti, group: "cars", category: "cars" },
  { name: "Hyundai", logo: hyundai, group: "cars", category: "cars" },
  { name: "Tata Motors", logo: tata, group: "cars", category: "cars" },
  { name: "Mahindra", logo: mahindra, group: "cars", category: "cars" },
  { name: "Toyota", logo: toyota, group: "cars", category: "cars" },
  { name: "Kia", logo: kia, group: "cars", category: "cars" },
  { name: "MG", logo: mg, group: "cars", category: "cars" },
  { name: "Skoda", logo: skoda, group: "cars", category: "cars" },
  { name: "BMW", logo: bmw, group: "cars", category: "cars" },
  { name: "Mercedes-Benz", logo: mercedes, group: "cars", category: "cars" },
  { name: "Renault", logo: renault, group: "cars", category: "cars" },
  { name: "Ford", logo: ford, group: "cars", category: "cars" },

  { name: "Honda", logo: honda, group: "bikes", category: "bikes" },
  { name: "Hero", logo: hero, group: "bikes", category: "bikes" },
  { name: "TVS", logo: tvs, group: "bikes", category: "bikes" },
  { name: "Bajaj", logo: bajaj, group: "bikes", category: "bikes" },
  { name: "Royal Enfield", logo: royalEnfield, group: "bikes", category: "bikes" },
  { name: "Yamaha", logo: yamaha, group: "bikes", category: "bikes" },
  { name: "Ola Electric", logo: ola, group: "bikes", category: "bikes" },

  { name: "Ashok Leyland", logo: ashokLeyland, group: "commercial", category: "trucks" },
  { name: "Eicher", logo: eicher, group: "commercial", category: "trucks" },
  { name: "BharatBenz", logo: bharatbenz, group: "commercial", category: "trucks" },
  { name: "Force Motors", logo: forceMotors, group: "commercial", category: "trucks" },
  { name: "Tata Motors", logo: tata, group: "commercial", category: "trucks" },

  { name: "Piaggio", logo: piaggio, group: "three-wheelers", category: "three-wheelers" },

  { name: "Mahindra Tractors", logo: mahindra, group: "tractors", category: "tractors" },
  { name: "Swaraj", logo: swaraj, group: "tractors", category: "tractors" },
  { name: "John Deere", logo: johnDeere, group: "tractors", category: "tractors" },
  { name: "Massey Ferguson", logo: masseyFerguson, group: "tractors", category: "tractors" },
  { name: "New Holland", logo: newHolland, group: "tractors", category: "tractors" },
  { name: "Sonalika", logo: sonalika, group: "tractors", category: "tractors" },
];

/** A mix of cars, bikes, trucks and tractors for the homepage strip. */
export const FEATURED_BRAND_NAMES = [
  "Maruti Suzuki",
  "Tata Motors",
  "Honda",
  "Royal Enfield",
  "Ashok Leyland",
  "Eicher",
  "Mahindra Tractors",
  "Swaraj",
] as const;

export const FEATURED_BRANDS: BrandEntry[] = FEATURED_BRAND_NAMES.flatMap((name) => {
  const entry = BRANDS.find((brand) => brand.name === name);
  return entry ? [entry] : [];
});
