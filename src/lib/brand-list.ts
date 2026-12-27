/**
 * Shared category-wise brand list for Motor Wallah.
 *
 * One source of truth for:
 *  - homepage category tabs / brand strip
 *  - /all-brands page
 *  - every vehicle form (category -> brand -> model)
 *
 * `brands` holds the customer-facing brand names exactly as listed for each
 * category. `catalogNames` maps a listed brand to the name used inside the
 * vehicle catalogue, so one brand never appears twice (e.g. "Tata" in Trucks
 * uses the existing "Tata Motors" catalogue key and its listings).
 */

export type BrandCategoryId =
  | "cars"
  | "bikes"
  | "trucks"
  | "buses"
  | "tractors"
  | "three-wheelers"
  | "ev";

export type BrandListBuyCategory = BrandCategoryId;

export type BrandCategory = {
  id: BrandCategoryId;
  /** Tab / group label. */
  label: string;
  /** BUY category used by /buy?category=... */
  buyCategory: BrandListBuyCategory;
  blurb: string;
  brands: string[];
  /** Listed name -> catalogue / listing brand name (only where they differ). */
  catalogNames?: Record<string, string>;
};

export const BRAND_CATEGORIES: BrandCategory[] = [
  {
    id: "cars",
    label: "Cars",
    buyCategory: "cars",
    blurb: "Hatchbacks, sedans and SUVs.",
    brands: [
      "Maruti Suzuki",
      "Hyundai",
      "Tata",
      "Mahindra",
      "Toyota",
      "Kia",
      "Honda",
      "Renault",
      "Nissan",
      "Volkswagen",
      "Skoda",
      "Ford",
      "MG",
      "Citroen",
      "Jeep",
      "Isuzu",
      "Force Motors",
      "Datsun",
      "BMW",
      "Mercedes-Benz",
      "Audi",
      "Lexus",
      "Land Rover",
      "Volvo",
      "BYD",
      "VinFast",
      "Tesla",
    ],
  },
  {
    id: "bikes",
    label: "Bikes",
    buyCategory: "bikes",
    blurb: "Motorcycles, scooters and EVs.",
    brands: [
      "Honda",
      "Bajaj",
      "TVS",
      "Hero",
      "Yamaha",
      "Suzuki",
      "KTM",
      "Jawa",
      "Royal Enfield",
      "Harley-Davidson",
      "Triumph",
      "Kawasaki",
      "Benelli",
      "Ducati",
      "BMW Motorrad",
      "Ultraviolette",
      "Revolt",
      "Ola Electric",
      "Komaki",
      "Matter",
      "Raptee",
      "Oben",
      "Tromox",
    ],
  },
  {
    id: "trucks",
    label: "Trucks",
    buyCategory: "trucks",
    blurb: "Light, medium and heavy trucks.",
    brands: [
      "Tata",
      "Ashok Leyland",
      "BharatBenz",
      "Eicher",
      "MAN",
      "Volvo",
      "Scania",
      "Isuzu",
      "Mahindra",
    ],
    catalogNames: {
      Tata: "Tata Motors",
      Eicher: "Eicher Trucks",
      Mahindra: "Mahindra Trucks",
    },
  },
  {
    id: "buses",
    label: "Buses",
    buyCategory: "buses",
    blurb: "School, staff, tourist and route buses.",
    brands: [
      "Tata",
      "Ashok Leyland",
      "Eicher",
      "BharatBenz",
      "Volvo",
      "Scania",
      "SML Isuzu",
      "Force Motors",
    ],
    catalogNames: {
      Tata: "Tata Buses",
      "Ashok Leyland": "Ashok Leyland Buses",
      Eicher: "Eicher Buses",
      BharatBenz: "BharatBenz Buses",
    },
  },
  {
    id: "tractors",
    label: "Tractors",
    buyCategory: "tractors",
    blurb: "Farm and haulage tractors.",
    brands: [
      "Mahindra",
      "Swaraj",
      "John Deere",
      "Kubota",
      "New Holland",
      "Massey Ferguson",
      "Escorts",
      "VST",
      "Captain",
      "Eicher",
      "Sonalika",
      "Powertrac",
      "Farmtrac",
      "Preet",
    ],
  },
  {
    id: "three-wheelers",
    label: "3-Wheelers",
    buyCategory: "three-wheelers",
    blurb: "Passenger and cargo autos.",
    brands: [
      "Bajaj",
      "Piaggio",
      "Mahindra",
      "TVS",
      "Atul Auto",
      "YC Electric",
      "Saera Electric",
      "Dilli Electric",
      "Zeniak Innovation",
      "Mini Metro EV",
      "J.S. Auto",
      "Energy Electric Vehicles",
      "Unique International",
      "Hotage India",
      "Sahni Anand E Vehicles",
      "SKS Trade India",
      "Hooghly Motors",
      "Terra Motors",
      "Kinetic Green",
      "Euler Motors",
      "Altigreen",
      "Lohia Auto",
      "Omega Seiki (OSM)",
      "YOUDHA",
      "Ele",
      "Komaki",
      "Montra Electric",
      "Baxy Mobility",
      "Greaves Electric Mobility",
      "Ceeon India",
      "Anglian Omega Group",
      "Tube Investments of India",
      "Goenka Electric Motor Vehicles",
      "Udaan E-Rickshaw",
      "Thukral Electric Bikes",
      "E-Ashwa Automotive",
      "CityLife EV",
      "Adapt Motors",
      "Vani Electric Vehicles (Jezza Motors)",
      "Gayam Motor Works",
      "Lectrix EV",
      "Saarthi E-Rickshaw",
    ],
    catalogNames: {
      Mahindra: "Mahindra (3W)",
      TVS: "TVS (3W)",
      "Atul Auto": "Atul",
    },
  },
  {
    id: "ev",
    label: "EV",
    buyCategory: "ev",
    blurb: "Electric cars, scooters and three-wheelers.",
    brands: [
      "Tata",
      "MG",
      "Mahindra",
      "Ola Electric",
      "Ather",
      "Hero Electric",
      "Bajaj",
      "TVS",
      "Revolt",
      "BYD",
      "Citroen",
      "Hyundai",
      "Kia",
      "VinFast",
      "Tesla",
      "BMW",
      "Volvo",
      "Maruti Suzuki",
      "Toyota",
      "Ultraviolette",
    ],
    catalogNames: {
      Tata: "Tata Motors (EV)",
      MG: "MG (EV)",
      Mahindra: "Mahindra (EV)",
      "Ola Electric": "Ola Electric (EV)",
      Ather: "Ather (EV)",
      Bajaj: "Bajaj (EV)",
      TVS: "TVS (EV)",
      BYD: "BYD (EV)",
      Hyundai: "Hyundai (EV)",
      Kia: "Kia (EV)",
      VinFast: "VinFast (EV)",
      Tesla: "Tesla (EV)",
      BMW: "BMW (EV)",
      Volvo: "Volvo (EV)",
      "Maruti Suzuki": "Maruti Suzuki (EV)",
      Toyota: "Toyota (EV)",
      Ultraviolette: "Ultraviolette (EV)",
    },
  },
];

export const getBrandCategory = (id: BrandCategoryId) =>
  BRAND_CATEGORIES.find((category) => category.id === id)!;

/** Listed brand name -> catalogue / listing brand name. */
export const canonicalBrandName = (categoryId: BrandCategoryId, listedName: string) => {
  const category = getBrandCategory(categoryId);
  return category.catalogNames?.[listedName] ?? listedName;
};

/** Canonical brand names for one category, in the listed order. */
export const canonicalBrandsFor = (categoryId: BrandCategoryId): string[] => {
  const category = getBrandCategory(categoryId);
  return category.brands.map((name) => canonicalBrandName(categoryId, name));
};

/** Canonical brand names for a BUY category id (cars, trucks, ev, ...). */
export const sharedBrandsForBuyCategory = (buyCategoryId: string): string[] => {
  const category = BRAND_CATEGORIES.find((item) => item.buyCategory === buyCategoryId);
  return category ? canonicalBrandsFor(category.id) : [];
};
