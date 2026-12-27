/**
 * Non-car vehicle categories. Each category owns its OWN Brand -> Model
 * catalogue and listings; a model may legitimately appear in more than one
 * category when the same vehicle is sold there too (e.g. Tata Ace is listed
 * under both SCV and Trucks). Cars live in vehicle-catalog.ts.
 */
import { DEMO_CONTENT_ENABLED } from "@/lib/production";

export type CategoryId =
  "ev" | "bikes" | "three-wheelers" | "scv" | "trucks" | "buses" | "tractors" | "taxi";

type Entry = [model: string, startYear: number, endYear: number];
const NOW = 2026;

export type CategoryDef = {
  id: CategoryId;
  title: string; // "Bikes"
  singular: string; // "Bike"
  to: string;
  blurb: string;
  fuels: string[];
  catalog: Record<string, Entry[]>;
};

export const CATEGORIES: CategoryDef[] = [
  {
    id: "ev",
    title: "EV (Electric Vehicle)",
    singular: "EV",
    to: "/buy?category=ev",
    blurb: "Electric cars, scooters and three-wheelers.",
    fuels: ["Electric"],
    catalog: {
      "Tata Motors (EV)": [
        ["Nexon EV", 2020, NOW],
        ["Tiago EV", 2023, NOW],
        ["Punch EV", 2024, NOW],
        ["Tigor EV", 2021, NOW],
        ["Curvv EV", 2024, NOW],
        ["Harrier EV", 2025, NOW],
        ["Sierra EV", 2025, NOW],
      ],
      "MG (EV)": [
        ["ZS EV", 2020, NOW],
        ["Comet EV", 2023, NOW],
        ["Windsor EV", 2024, NOW],
        ["Hector Tomahawk EV", 2026, NOW],
        ["Cyberster", 2025, NOW],
        ["M9", 2025, NOW],
      ],
      "Mahindra (EV)": [
        ["XUV400 EV", 2023, NOW],
        ["BE 6", 2025, NOW],
        ["XEV 9e", 2025, NOW],
        ["XEV 9S", 2025, NOW],
      ],
      "BYD (EV)": [
        ["Atto 3", 2022, NOW],
        ["eMAX 7", 2024, NOW],
        ["Seal", 2024, NOW],
        ["Sealion 7", 2025, NOW],
      ],
      "Ola Electric (EV)": [
        ["S1 Pro", 2021, NOW],
        ["S1 Air", 2023, NOW],
        ["Roadster X", 2025, NOW],
        ["S1 X", 2023, NOW],
        ["Roadster Pro", 2025, NOW],
      ],
      "Ather (EV)": [
        ["450X", 2020, NOW],
        ["Rizta", 2024, NOW],
        ["450 Plus", 2021, NOW],
        ["450 Apex", 2024, NOW],
      ],
      "TVS (EV)": [
        ["iQube", 2020, NOW],
        ["Orbiter", 2025, NOW],
      ],
      "Bajaj (EV)": [["Chetak", 2020, NOW]],
      "Hero Electric": [
        ["Optima", 2018, NOW],
        ["NYX", 2019, NOW],
        ["Photon", 2019, NOW],
      ],
      Revolt: [
        ["RV400", 2019, NOW],
        ["RV300", 2019, NOW],
        ["RVX", 2025, NOW],
      ],
      Citroen: [["eC3", 2023, NOW]],
      "Hyundai (EV)": [
        ["Creta Electric", 2025, NOW],
        ["Ioniq 5", 2023, NOW],
      ],
      "Kia (EV)": [
        ["EV6", 2022, NOW],
        ["EV9", 2024, NOW],
        ["Syros EV", 2025, NOW],
        ["Carens Clavis EV", 2025, NOW],
      ],
      "VinFast (EV)": [
        ["VF6", 2024, NOW],
        ["VF7", 2024, NOW],
        ["VF MPV 7", 2025, NOW],
        ["Limo Green", 2025, NOW],
      ],
      "Tesla (EV)": [
        ["Model 3", 2021, NOW],
        ["Model Y", 2021, NOW],
        ["Roadster", 2025, NOW],
      ],
      "BMW (EV)": [
        ["i4", 2022, NOW],
        ["i5", 2024, NOW],
        ["i7", 2023, NOW],
        ["iX", 2022, NOW],
      ],
      "Volvo (EV)": [
        ["EX90", 2025, NOW],
        ["XC40 Recharge", 2022, NOW],
      ],
      "Maruti Suzuki (EV)": [["e Vitara", 2025, NOW]],
      "Toyota (EV)": [["Ebella", 2025, NOW]],
      "Ultraviolette (EV)": [
        ["F77", 2023, NOW],
        ["X47 Venom", 2025, NOW],
      ],
    },
  },
  {
    id: "bikes",
    title: "Bikes",
    singular: "Bike",
    to: "/buy/bikes",
    blurb: "Pre-owned motorcycles and scooters, checked and ready to ride.",
    fuels: ["Petrol", "Electric"],
    catalog: {
      Hero: [
        ["Splendor Plus", 2004, NOW],
        ["Splendor Plus XTEC", 2021, NOW],
        ["HF Deluxe", 2005, NOW],
        ["Passion Pro", 2009, NOW],
        ["Passion Plus", 2005, 2015],
        ["Glamour", 2005, NOW],
        ["Xtreme 125R", 2024, NOW],
        ["Xtreme 160R 4V", 2023, NOW],
        ["Xtreme 250R", 2025, NOW],
        ["Xoom", 2023, NOW],
        ["Destini 125", 2011, NOW],
        ["Pleasure", 2006, NOW],
        ["Xpulse 200", 2019, NOW],
        ["Karizma", 2003, 2019],
      ],
      Honda: [
        ["Activa", 2001, NOW],
        ["Shine", 2006, NOW],
        ["SP 125", 2019, NOW],
        ["Unicorn", 2005, NOW],
        ["CB350", 2021, NOW],
        ["CB300F", 2022, NOW],
        ["Hornet 2.0", 2020, NOW],
        ["Dio", 2002, NOW],
        ["Grazia", 2018, NOW],
        ["Aviator", 2009, NOW],
        ["XR 300L", 2025, NOW],
        ["XR 300 Rally", 2025, NOW],
        ["Rebel 500", 2017, NOW],
        ["CB Hornet 160R", 2015, 2020],
      ],
      Bajaj: [
        ["Pulsar 150", 2001, NOW],
        ["Pulsar NS200", 2012, NOW],
        ["Pulsar N160", 2022, NOW],
        ["Pulsar NS125", 2021, NOW],
        ["Platina", 2006, NOW],
        ["Avenger", 2005, NOW],
        ["Dominar 400", 2016, NOW],
        ["Chetak", 2020, NOW],
        ["CT 110X", 2023, NOW],
        ["Freedom 125", 2024, NOW],
        ["Discover", 2004, 2020],
      ],
      TVS: [
        ["Apache RTR 160", 2007, NOW],
        ["Apache RTR 180", 2010, NOW],
        ["Apache RTR 200 4V", 2016, NOW],
        ["Raider", 2022, NOW],
        ["Ronin", 2022, NOW],
        ["Jupiter", 2013, NOW],
        ["Ntorq 125", 2018, NOW],
        ["Scooty Pep+", 2006, NOW],
        ["iQube", 2020, NOW],
        ["Star City", 2005, NOW],
        ["XL100", 2015, NOW],
      ],
      "Royal Enfield": [
        ["Classic 350", 2009, NOW],
        ["Bullet 350", 2000, NOW],
        ["Hunter 350", 2022, NOW],
        ["Himalayan", 2016, NOW],
        ["Meteor 350", 2020, NOW],
        ["Interceptor 650", 2018, NOW],
        ["Continental GT 650", 2018, NOW],
        ["Super Meteor 650", 2023, NOW],
        ["Shotgun 650", 2024, NOW],
        ["Thunderbird 350", 2002, 2020],
      ],
      Yamaha: [
        ["FZ", 2008, NOW],
        ["R15", 2008, NOW],
        ["MT 15 V2", 2022, NOW],
        ["RayZR 125", 2018, NOW],
        ["Fascino", 2015, NOW],
        ["RX 100", 1985, 2003],
      ],
      Suzuki: [
        ["Access 125", 2007, NOW],
        ["Burgman Street", 2018, NOW],
        ["Gixxer", 2014, NOW],
        ["V-Strom SX", 2022, NOW],
        ["Hayate", 2012, 2018],
        ["Swish", 2014, 2019],
      ],
      "Ola Electric": [
        ["S1 Pro", 2021, NOW],
        ["S1 Air", 2023, NOW],
        ["S1 X", 2023, NOW],
        ["Roadster Pro", 2025, NOW],
      ],
      KTM: [
        ["Duke 200", 2012, NOW],
        ["Duke 250", 2017, NOW],
        ["Duke 390", 2014, NOW],
        ["RC 390", 2015, NOW],
        ["RC 200", 2018, NOW],
        ["250 Adventure", 2021, NOW],
        ["390 Adventure", 2020, NOW],
      ],
      Jawa: [
        ["Jawa 42", 2018, NOW],
        ["Jawa 42 Bobber", 2022, NOW],
        ["Jawa Perak", 2020, NOW],
        ["Yezdi Roadster", 2022, NOW],
        ["Yezdi Scrambler", 2022, NOW],
        ["Jawa Classic", 2018, NOW],
      ],
      "Harley-Davidson": [
        ["Iron 883", 2010, NOW],
        ["Forty-Eight", 2010, NOW],
        ["X350", 2023, NOW],
        ["X440", 2023, NOW],
        ["Sportster S", 2021, NOW],
        ["Fat Boy", 2010, NOW],
        ["Road King", 2010, NOW],
      ],
      Triumph: [
        ["Trident 800", 2025, NOW],
        ["Speed 400", 2023, NOW],
        ["Scrambler 400X", 2023, NOW],
        ["Bonneville", 2000, NOW],
        ["Tiger 900", 2020, NOW],
      ],
      Kawasaki: [
        ["Z300", 2015, NOW],
        ["KLE500", 2025, NOW],
        ["Ninja 300", 2013, NOW],
        ["Ninja 400", 2018, NOW],
        ["Ninja 650", 2017, NOW],
        ["Ninja ZX-10R", 2011, NOW],
        ["Versys 650", 2016, NOW],
      ],
      Benelli: [
        ["TRK 552", 2025, NOW],
        ["Imperiale 400", 2020, NOW],
        ["Leoncino 500", 2019, NOW],
      ],
      Ducati: [
        ["Hypermotard V2", 2025, NOW],
        ["Panigale V2", 2020, NOW],
        ["Panigale V4", 2018, NOW],
        ["Monster", 2015, NOW],
        ["Scrambler Icon", 2015, NOW],
      ],
      "BMW Motorrad": [
        ["R 12 G/S", 2025, NOW],
        ["G 310 R", 2016, NOW],
        ["G 310 GS", 2017, NOW],
        ["S 1000 RR", 2010, NOW],
      ],
      Ultraviolette: [
        ["F77", 2023, NOW],
        ["X47 Venom", 2025, NOW],
      ],
      Revolt: [
        ["RV400", 2019, NOW],
        ["RVX", 2025, NOW],
      ],
      Komaki: [
        ["Ranger", 2021, NOW],
        ["MX16 Pro", 2023, NOW],
        ["CAT 3.0", 2023, NOW],
      ],
      Matter: [["Aera", 2023, NOW]],
      Raptee: [["T 30", 2025, NOW]],
      Oben: [["Rorr EZ", 2024, NOW]],
      Tromox: [["MC 10", 2024, NOW]],
    },
  },
  {
    id: "three-wheelers",
    title: "3-Wheelers",
    singular: "3-Wheeler",
    to: "/buy/three-wheelers",
    blurb: "Passenger and cargo auto-rickshaws for daily earning.",
    fuels: ["Petrol", "Diesel", "CNG", "LPG", "Electric"],
    catalog: {
      Bajaj: [
        ["RE Compact", 2000, NOW],
        ["Maxima", 2012, NOW],
        ["Maxima Cargo", 2013, NOW],
        ["WEGO P5009", 2022, NOW],
        ["WEGO P5012", 2022, NOW],
        ["WEGO P7009", 2022, NOW],
        ["WEGO P7012", 2022, NOW],
        ["WEGO P9018", 2022, NOW],
        ["WEGO C9009", 2022, NOW],
        ["WEGO C9012", 2022, NOW],
        ["Maxima XL Cargo E-TEC 12.0", 2022, NOW],
        ["Maxima XL Cargo E-TEC 9.0", 2022, NOW],
        ["Riki", 2023, NOW],
        ["GoGo P7012", 2023, NOW],
      ],
      Piaggio: [
        ["Ape City", 2000, NOW],
        ["Ape City Plus", 2014, NOW],
        ["Ape Auto DX", 2012, NOW],
        ["Ape Wave", 2023, NOW],
        ["Ape E City FX Max", 2023, NOW],
        ["Ape E City Ultra", 2024, NOW],
        ["Ape Xtra LDX", 2010, NOW],
        ["Ape Xtra LDX Plus", 2019, NOW],
        ["Ape Xtra Classic", 2015, NOW],
        ["Ape E Xtra FX", 2021, NOW],
        ["Ape E Xtra FX Max", 2023, NOW],
        ["Ape NXT Plus", 2024, NOW],
        ["Ape E-City", 2019, NOW],
      ],
      "Mahindra (3W)": [
        ["Alfa", 2005, NOW],
        ["Treo", 2018, NOW],
        ["Treo HRT", 2019, NOW],
        ["Treo Plus SFT", 2022, NOW],
        ["Treo Plus HRT", 2022, NOW],
        ["Treo SFT SM", 2021, NOW],
        ["Treo HRT SM", 2021, NOW],
        ["Treo XTRA HRT", 2023, NOW],
        ["Treo XTRA SFT", 2023, NOW],
        ["UDO ST", 2021, NOW],
        ["Treo Zor", 2020, NOW],
        ["Zor Grand", 2021, NOW],
        ["E-Alfa Cargo", 2019, NOW],
        ["UDO Electric", 2022, NOW],
        ["Zor Grand Range+ DV Plus", 2023, NOW],
      ],
      "TVS (3W)": [
        ["King", 2008, NOW],
        ["King Deluxe", 2012, NOW],
        ["King Kargo", 2015, NOW],
        ["King Kargo HD CNG", 2022, NOW],
        ["King Kargo HD EV", 2023, NOW],
        ["King EV MAX", 2023, NOW],
        ["King Duramax Plus", 2024, NOW],
      ],
      Atul: [
        ["Gem", 2014, NOW],
        ["Shakti", 2006, NOW],
        ["Gemini+", 2021, NOW],
        ["Rik", 2022, NOW],
        ["ATUL-E", 2022, NOW],
        ["Elite", 2023, NOW],
      ],
      // Local e-rickshaw brands requested for the 3-wheeler marketplace.
      "Khalsa EV": [
        ["E-Rickshaw Deluxe", 2020, NOW],
        ["E-Rickshaw Passenger", 2021, NOW],
      ],
      "All Fine EV": [
        ["E-Rickshaw Gold", 2020, NOW],
        ["E-Rickshaw Cargo", 2022, NOW],
      ],
      "YC Electric": [
        ["Yatri Super", 2020, NOW],
        ["Yatri Deluxe", 2020, NOW],
        ["Yatri", 2019, NOW],
        ["E-Loader", 2021, NOW],
        ["Yatri Cart", 2021, NOW],
      ],
      "Saera Electric": [
        ["Mayuri", 2019, NOW],
        ["Mayuri Cargo", 2021, NOW],
      ],
      "Dilli Electric": [
        ["CityLife", 2020, NOW],
        ["CityLife Cargo", 2021, NOW],
      ],
      "Zeniak Innovation": [
        ["E-Rickshaw", 2020, NOW],
        ["E-Loader", 2021, NOW],
      ],
      "Mini Metro EV": [
        ["E-Rickshaw", 2020, NOW],
        ["E-Loader", 2021, NOW],
      ],
      "J.S. Auto": [
        ["E-Rickshaw", 2020, NOW],
        ["E-Loader", 2021, NOW],
      ],
      "Energy Electric Vehicles": [
        ["E-Rickshaw", 2020, NOW],
        ["E-Loader", 2021, NOW],
      ],
      "Unique International": [
        ["E-Rickshaw", 2020, NOW],
        ["E-Loader", 2021, NOW],
      ],
      "Hotage India": [
        ["E-Rickshaw", 2020, NOW],
        ["E-Loader", 2021, NOW],
      ],
      "Sahni Anand E Vehicles": [
        ["E-Rickshaw", 2020, NOW],
        ["E-Loader", 2021, NOW],
      ],
      "SKS Trade India": [
        ["E-Rickshaw", 2020, NOW],
        ["E-Loader", 2021, NOW],
      ],
      "Hooghly Motors": [
        ["E-Rickshaw", 2020, NOW],
        ["E-Loader", 2021, NOW],
      ],
      "Terra Motors": [
        ["E-Rickshaw", 2020, NOW],
        ["E-Loader", 2021, NOW],
      ],
      "Kinetic Green": [
        ["Safar Jumbo", 2019, NOW],
        ["Safar Smart", 2021, NOW],
      ],
      "Euler Motors": [
        ["NEO HiRANGE", 2023, NOW],
        ["HiCity", 2024, NOW],
        ["HiLoad EV", 2021, NOW],
      ],
      Altigreen: [
        ["neEV Tez", 2022, NOW],
        ["neEV HD", 2023, NOW],
      ],
      "Lohia Auto": [
        ["Narain DX", 2019, NOW],
        ["Narain Ice", 2021, NOW],
      ],
      "Omega Seiki (OSM)": [
        ["Stream", 2020, NOW],
        ["Stream City", 2021, NOW],
        ["Stream City Qik", 2022, NOW],
        ["Rage Plus", 2021, NOW],
        ["Rage+ Rapid EV", 2022, NOW],
        ["Rage Plus ATR", 2022, NOW],
        ["Rage Plus Garbage Tipper", 2022, NOW],
      ],
      YOUDHA: [
        ["Trevo Cargo", 2022, NOW],
        ["EPOD", 2022, NOW],
        ["Passenger", 2021, NOW],
        ["G-VAN", 2022, NOW],
      ],
      Ele: [
        ["E-Rickshaw", 2020, NOW],
        ["1000 i E-Rickshaw", 2021, NOW],
        ["5000 Ss", 2021, NOW],
        ["E-Loader", 2021, NOW],
      ],
      Komaki: [
        ["CAT 2.0", 2022, NOW],
        ["CAT 3.0", 2023, NOW],
      ],
      "Montra Electric": [
        ["E-Rickshaw", 2020, NOW],
        ["E-Loader", 2021, NOW],
      ],
      "Baxy Mobility": [
        ["E-Rickshaw", 2020, NOW],
        ["E-Loader", 2021, NOW],
      ],
      "Greaves Electric Mobility": [
        ["E-Rickshaw", 2020, NOW],
        ["E-Loader", 2021, NOW],
      ],
      "Ceeon India": [
        ["E-Rickshaw", 2020, NOW],
        ["E-Loader", 2021, NOW],
      ],
      "Anglian Omega Group": [
        ["E-Rickshaw", 2020, NOW],
        ["E-Loader", 2021, NOW],
      ],
      "Tube Investments of India": [
        ["E-Rickshaw", 2020, NOW],
        ["E-Loader", 2021, NOW],
      ],
      "Goenka Electric Motor Vehicles": [
        ["E-Rickshaw", 2020, NOW],
        ["E-Loader", 2021, NOW],
      ],
      "Udaan E-Rickshaw": [
        ["E-Rickshaw", 2020, NOW],
        ["E-Loader", 2021, NOW],
      ],
      "Thukral Electric Bikes": [
        ["E-Rickshaw", 2020, NOW],
        ["E-Loader", 2021, NOW],
      ],
      "E-Ashwa Automotive": [
        ["E-Rickshaw", 2020, NOW],
        ["E-Loader", 2021, NOW],
      ],
      "CityLife EV": [
        ["E-Rickshaw", 2020, NOW],
        ["E-Loader", 2021, NOW],
      ],
      "Adapt Motors": [
        ["E-Rickshaw", 2020, NOW],
        ["E-Loader", 2021, NOW],
      ],
      "Vani Electric Vehicles (Jezza Motors)": [
        ["E-Rickshaw", 2020, NOW],
        ["E-Loader", 2021, NOW],
      ],
      "Gayam Motor Works": [
        ["E-Rickshaw", 2020, NOW],
        ["E-Loader", 2021, NOW],
      ],
      "Lectrix EV": [
        ["E-Rickshaw", 2020, NOW],
        ["E-Loader", 2021, NOW],
      ],
      "Saarthi E-Rickshaw": [
        ["E-Rickshaw", 2020, NOW],
        ["E-Loader", 2021, NOW],
      ],
    },
  },
  {
    id: "scv",
    title: "SCV",
    singular: "Small Commercial Vehicle",
    to: "/buy/scv",
    blurb: "Mini trucks and pickups for local goods transport.",
    fuels: ["Petrol", "Diesel", "CNG", "Electric"],
    catalog: {
      "Tata (SCV)": [
        ["Ace", 2005, NOW],
        ["Ace Gold", 2014, NOW],
        ["Intra V30", 2019, NOW],
        ["Yodha", 2018, NOW],
        ["Magic", 2007, NOW],
      ],
      "Mahindra (SCV)": [
        ["Bolero Pickup", 2007, NOW],
        ["Jeeto", 2015, NOW],
        ["Supro", 2015, NOW],
        ["Maxx Pik-Up", 2008, 2018],
      ],
      "Maruti Suzuki (SCV)": [["Super Carry", 2016, NOW]],
      "Ashok Leyland (SCV)": [
        ["Dost", 2011, NOW],
        ["Bada Dost", 2022, NOW],
      ],
      "Piaggio (SCV)": [["Porter 700", 2010, 2020]],
    },
  },
  {
    id: "trucks",
    title: "Trucks",
    singular: "Truck",
    to: "/buy/trucks",
    blurb: "Light, medium and heavy trucks for long-haul and fleet use.",
    fuels: ["Diesel", "CNG"],
    catalog: {
      "Tata Motors": [
        ["Ace", 2005, NOW],
        ["Intra V30", 2019, NOW],
        ["407", 1986, NOW],
        ["LPT 1109", 2005, NOW],
        ["Signa 4825", 2016, NOW],
        ["Prima 5530", 2009, NOW],
        ["Ultra 1918", 2014, NOW],
      ],
      "Ashok Leyland": [
        ["Dost", 2011, NOW],
        ["Guru", 2015, NOW],
        ["Partner", 2014, NOW],
        ["Ecomet 1615", 2011, NOW],
        ["Boss 1115", 2013, NOW],
        ["2820 Tipper", 2010, NOW],
        ["Captain", 2010, NOW],
      ],
      "Eicher Trucks": [
        ["Pro 2049", 2017, NOW],
        ["Pro 3015", 2014, NOW],
        ["11.10", 2000, 2016],
      ],
      BharatBenz: [
        ["1617R", 2012, NOW],
        ["Accelo 1016", 2014, NOW],
        ["1217R", 2013, NOW],
        ["2823R", 2012, NOW],
        ["3528C", 2014, NOW],
        ["3828R", 2015, NOW],
      ],
      "Mahindra Trucks": [
        ["Jeeto", 2015, NOW],
        ["Supro", 2015, NOW],
        ["Furio 7", 2019, NOW],
        ["Blazo X 28", 2015, NOW],
        ["LoadKing Optimo", 2016, NOW],
      ],
      MAN: [
        ["CLA 25.300", 2010, NOW],
        ["TGS 33.400", 2015, NOW],
        ["TGX 40.400", 2016, NOW],
      ],
      Volvo: [
        ["FM 420", 2010, NOW],
        ["FH 520", 2012, NOW],
        ["FMX 460", 2015, NOW],
      ],
      Scania: [
        ["R 500", 2010, NOW],
        ["G 410", 2012, NOW],
        ["S 500", 2016, NOW],
      ],
      Isuzu: [
        ["FVR", 2015, NOW],
        ["FVM", 2016, NOW],
        ["D-Max", 2012, NOW],
      ],
    },
  },
  {
    id: "buses",
    title: "Buses",
    singular: "Bus",
    to: "/buy/buses",
    blurb: "School, staff, tourist and route buses.",
    fuels: ["Diesel", "CNG", "Electric"],
    catalog: {
      "Tata Buses": [
        ["Starbus", 2005, NOW],
        ["Starbus City", 2010, NOW],
        ["Starbus Ultra School", 2012, NOW],
        ["Starbus EV", 2022, NOW],
        ["Magna", 2010, NOW],
        ["Cityride", 2008, NOW],
        ["Winger", 2007, NOW],
      ],
      "Ashok Leyland Buses": [
        ["Viking", 1990, NOW],
        ["Lynx", 2007, NOW],
        ["Eagle", 2015, NOW],
        ["Sunshine", 2012, NOW],
        ["Oyster", 2019, NOW],
      ],
      "Eicher Buses": [
        ["Skyline Pro", 2014, NOW],
        ["Starline", 2012, NOW],
      ],
      "Force Motors": [
        ["Traveller", 2004, NOW],
        ["Traveller Mono Bus", 2020, NOW],
        ["Urbania", 2022, NOW],
      ],
      "BharatBenz Buses": [
        ["School Bus", 2020, NOW],
        ["Staff Bus 1017", 2015, NOW],
      ],
      Volvo: [
        ["9600", 2010, NOW],
        ["9400", 2008, NOW],
      ],
      Scania: [
        ["Metrolink", 2012, NOW],
        ["Touring", 2012, NOW],
        ["Interlink", 2015, NOW],
      ],
      "SML Isuzu": [
        ["S7", 2010, NOW],
        ["Executive", 2012, NOW],
      ],
    },
  },
  {
    id: "tractors",
    title: "Tractors",
    singular: "Tractor",
    to: "/buy/tractors",
    blurb: "Field-ready tractors for farming and haulage.",
    fuels: ["Diesel"],
    catalog: {
      Mahindra: [
        ["275 DI", 2000, NOW],
        ["475 DI", 2008, NOW],
        ["575 DI", 2000, NOW],
        ["575 DI XP Plus", 2020, NOW],
        ["YUVO TECH+ 585 4WD", 2019, NOW],
        ["ARJUN NOVO 605 DI", 2018, NOW],
        ["Yuvraj 215 NXT", 2017, NOW],
        ["NOVO 655 DI 4WD", 2020, NOW],
        ["Arjun 555", 2006, NOW],
        ["Yuvo 575", 2016, NOW],
      ],
      Swaraj: [
        ["744 FE", 2000, NOW],
        ["744 XT", 2014, NOW],
        ["855 FE", 2000, NOW],
        ["735 FE", 2000, NOW],
        ["742 XT", 2015, NOW],
        ["Target 630", 2016, NOW],
        ["Code 11 HP", 2018, NOW],
      ],
      Sonalika: [
        ["DI 745", 2005, NOW],
        ["Tiger 50", 2016, NOW],
        ["Tiger DI 60 CRDS", 2019, NOW],
        ["Tiger Electric", 2023, NOW],
      ],
      "John Deere": [
        ["5050D", 2005, NOW],
        ["5050 D 4WD", 2012, NOW],
        ["5310", 2008, NOW],
        ["5130 M", 2018, NOW],
      ],
      "Massey Ferguson": [
        ["241 DI", 2000, NOW],
        ["241 DI MAHA SHAKTI", 2010, NOW],
        ["1035 DI", 2000, NOW],
      ],
      "New Holland": [
        ["3630 TX", 2009, NOW],
        ["3630 TX Super Plus+", 2014, NOW],
        ["3630 TX Special Edition", 2016, NOW],
        ["Excel Ultima 5510 4WD", 2018, NOW],
      ],
      Eicher: [
        ["380", 2005, NOW],
        ["380 4WD Prima G3", 2016, NOW],
        ["188", 2012, NOW],
      ],
      Kubota: [
        ["MU5501", 2015, NOW],
        ["B2441", 2015, NOW],
      ],
      Escorts: [
        ["Farmtrac 60", 2005, NOW],
        ["Farmtrac 60 PowerMaxx", 2015, NOW],
        ["Farmtrac 45", 2008, NOW],
        ["Farmtrac 45 Promaxx", 2016, NOW],
        ["Powertrac 439", 2010, NOW],
      ],
      VST: [
        ["Shakti 375", 2012, NOW],
        ["939 DI", 2016, NOW],
        ["Mitsubishi 180", 2008, NOW],
      ],
      Captain: [
        ["200 DI", 2010, NOW],
        ["280 DI", 2012, NOW],
      ],
      Powertrac: [
        ["Digitrac PP 46i", 2020, NOW],
        ["Euro 45", 2015, NOW],
      ],
      Farmtrac: [
        ["60 PowerMaxx", 2015, NOW],
        ["45", 2008, NOW],
        ["45 Promaxx", 2016, NOW],
      ],
      Preet: [["8049 4WD", 2018, NOW]],
    },
  },
  {
    id: "taxi",
    title: "Taxi",
    singular: "Taxi",
    to: "/buy/taxi",
    blurb: "Commercial-registered (yellow plate) cars for taxi and fleet operators.",
    fuels: ["Petrol", "Diesel", "CNG", "Electric"],
    catalog: {
      "Maruti Suzuki (Taxi)": [
        ["Dzire Tour S", 2015, NOW],
        ["Ertiga Tour M", 2019, NOW],
        ["Wagon R Tour", 2019, NOW],
        ["Eeco Tour", 2018, NOW],
      ],
      "Hyundai (Taxi)": [
        ["Aura Prime T", 2023, NOW],
        ["Xcent Prime", 2018, 2023],
      ],
      "Toyota (Taxi)": [
        ["Innova Crysta (Commercial)", 2016, NOW],
        ["Etios (Commercial)", 2013, 2020],
      ],
      "Tata (Taxi)": [
        ["Xpres-T EV", 2021, NOW],
        ["Indica (Commercial)", 2000, 2018],
      ],
    },
  },
];

export const getCategory = (id: CategoryId) => CATEGORIES.find((c) => c.id === id)!;

const inYear = (e: Entry, y?: number) => !y || (y >= e[1] && y <= e[2]);

export const categoryBrands = (c: CategoryDef, year?: string) => {
  const y = year ? Number(year) : undefined;
  return Object.keys(c.catalog).filter((b) => c.catalog[b]!.some((e) => inYear(e, y)));
};

export const categoryModels = (c: CategoryDef, brand?: string, year?: string) => {
  const y = year ? Number(year) : undefined;
  const brands = brand ? [brand] : Object.keys(c.catalog);
  const list = brands.flatMap((b) =>
    (c.catalog[b] ?? []).filter((e) => inYear(e, y)).map((e) => e[0]),
  );
  return brand ? list : Array.from(new Set(list)).sort((a, b) => a.localeCompare(b));
};

export type CategoryListing = {
  id: string;
  category: CategoryId;
  brand: string;
  model: string;
  year: number;
  price: number; // ₹ lakh
  kilometres: number;
  fuel: string;
  location: string;
  ownership: string;
};

const LOCS = ["Indore", "Bhopal", "Ujjain", "Dewas"];

/**
 * Demo fuel assignment. Electric-only models must never be shown with a
 * combustion fuel (or the other way round), because the BUY page derives its
 * model-specific fuel options from these records.
 */
const ELECTRIC_MODEL = /(\be-?city|treo|chetak|rickshaw|\bs1\b|s1 pro|s1 air|xpres|electric|\bev\b)/i;

const fuelFor = (categoryId: CategoryId, model: string, index: number): string => {
  if (categoryId === "ev" || ELECTRIC_MODEL.test(model)) return "Electric";
  switch (categoryId) {
    case "bikes":
      return "Petrol";
    case "trucks":
    case "buses":
    case "tractors":
      return "Diesel";
    case "scv":
      return index % 4 === 3 ? "CNG" : "Diesel";
    case "taxi":
      return (["Diesel", "CNG", "Petrol"] as const)[index % 3]!;
    case "three-wheelers":
      return (["CNG", "Petrol", "Diesel"] as const)[index % 3]!;
    default:
      return "Petrol";
  }
};
const OWN = ["First Owner", "Second Owner"];
const BASE_PRICE: Record<CategoryId, number> = {
  ev: 9.5,
  bikes: 0.6,
  "three-wheelers": 1.6,
  scv: 3.8,
  trucks: 14,
  buses: 11,
  tractors: 4.5,
  taxi: 5.2,
};

/**
 * Seeded listings — 6 per category, always valid Brand -> Model pairs.
 * Switched off in production (see src/lib/production.ts): the marketplace
 * starts empty and fills from real listings.
 */
export const CATEGORY_LISTINGS: CategoryListing[] = DEMO_CONTENT_ENABLED
  ? CATEGORIES.flatMap((c) => {
  const pairs = Object.entries(c.catalog).flatMap(([b, es]) => es.map((e) => ({ b, e })));
  return Array.from({ length: 6 }, (_, i) => {
    const { b, e } = pairs[(i * 5) % pairs.length]!;
    const year = Math.max(e[1], Math.min(e[2], 2024 - i));
    return {
      id: `${c.id}-${i + 1}`,
      category: c.id,
      brand: b,
      model: e[0],
      year,
      price: Math.round(BASE_PRICE[c.id] * (1 + ((i * 37) % 60) / 100) * 100) / 100,
      kilometres: (c.id === "bikes" ? 4000 : c.id === "ev" ? 12000 : 18000) * (i + 1),
      fuel: fuelFor(c.id, e[0], i),
      location: LOCS[i % LOCS.length]!,
      ownership: OWN[i % 2]!,
    };
  });
    })
  : [];

export const listingsFor = (id: CategoryId) => CATEGORY_LISTINGS.filter((l) => l.category === id);
