import { norm } from "./names.ts";

/**
 * Hexens' public audit clients (hexens.io/audit-reports, 228 reports read on 2026-12-24).
 * A match puts a project in the "existing client" band: not a new lead, but flagged when a
 * re-audit looks due. Editable in Settings; this is the starting list.
 */
export const HEXENS_CLIENTS = [
  "Polygon", "Polygon zkEVM", "1inch", "Lido", "EigenCloud", "EigenLayer", "Eigen Labs", "Mantle", "mETH Protocol",
  "RISC Zero", "Socket", "GLIF", "QuickSwap", "Fungify", "Celo", "cLabs", "Persistence", "Holonym", "Camino",
  "API3", "TON", "Slash Payments", "Fastex", "Algebra", "Manifold Finance", "Azuro", "Ducata", "CoinRoutes",
  "Defexa", "Astrolab", "Mintify", "Mantissa Finance", "Eywa", "RociFi", "4k", "Fuel", "Auto Finance", "Tokemak",
  "Ava Labs", "Avalanche", "Boba Network", "Deq", "Hashflow", "Layerswap", "TRAIN Protocol", "LayerZero",
  "Logarithm", "ParaSwap", "Velora", "Pencils Protocol", "Rush Trading", "Secured Finance", "Spool", "StakeWise",
  "Swell", "Valantis", "Yelay", "PancakeSwap", "Zealous", "Moonbound", "BasisOS", "UFarm", "Lendle", "ZKsync",
  "Matter Labs", "Zharta", "Wintermute", "t3rn", "Thesauros", "Chaos Labs", "DIN", "Kyber Network", "KyberSwap",
  "Katana", "Fanpla", "TrenDex", "JuiceSwap", "Usual", "Everclear", "Connext", "Cybro", "CrossCurve", "Sentio",
  "Royco", "ANQ", "Elfomo", "KalqiX", "Shib", "Shiba Inu", "OBSDN", "LayerCover", "Alien Base", "IRIS", "Kerne",
  "Flipper", "Trady", "AnchorVaultCoin", "Holdfast", "ROWA", "LEDiG", "Re7 Labs", "SquadSwap",
  "Automated Liquidity Manager", "Tomorrow", "MetaLeX", "MINT", "OXN", "Fermah", "Stabilizer", "Plyra",
];

/**
 * Incumbents: projects every security firm already chases, with in-house security and several
 * top auditors. They land in band E (deprioritised) whatever their numbers say.
 */
export const INCUMBENTS = [
  "Uniswap", "Aave", "Compound", "Curve", "MakerDAO", "Sky", "Balancer", "Synthetix", "Yearn", "Convex",
  "GMX", "dYdX", "Chainlink", "Optimism", "Arbitrum", "Starknet", "Starkware", "Coinbase", "Base", "Gnosis",
  "Safe", "OpenSea", "Morpho", "Pendle", "Ethena", "Jupiter", "Raydium", "Hyperliquid", "Frax", "Rocket Pool",
  "SushiSwap", "Euler", "Spark", "Circle", "Tether", "Binance", "Wormhole", "Across", "Stargate", "Ondo",
];

export const isHexensClient = (name: string, extra: string[] = []) => matchesAny(name, [...HEXENS_CLIENTS, ...extra]);
export const isIncumbent = (name: string, extra: string[] = []) => matchesAny(name, [...INCUMBENTS, ...extra]);

function matchesAny(name: string, list: string[]): boolean {
  const n = norm(name);
  if (n.length < 2) return false;
  return list.some((c) => norm(c) === n);
}

/**
 * The firm profile sent with every copilot scan, so reports score against Hexens' services.
 * Built from hexens.io (services, languages, pricing) and its public client list; editable in
 * Settings before use. Shape: security-gtm-copilot lib/onboarding/profile.ts (FirmProfile).
 */
export const HEXENS_PROFILE = {
  version: 1,
  company: {
    name: "Hexens",
    website: "https://hexens.io",
    teamPage: "",
    github: "https://github.com/Hexens",
    reports: "https://hexens.io/audit-reports",
    docs: "",
    x: "",
    contests: "https://r.xyz",
  },
  services: [
    "smart_contract_audit", "protocol_audit", "zk_audit", "wallet_audit", "pentest", "red_team",
    "monitoring", "bug_bounty", "advisory",
  ],
  languages: ["Solidity", "Rust", "Move", "Vyper", "Cairo", "Circom", "Go"],
  chains: ["Ethereum", "Arbitrum", "Optimism", "Base", "Polygon", "BNB Chain", "Avalanche", "zkSync", "Starknet", "Solana", "Sui", "Aptos", "TON"],
  teamSize: "51-150",
  tier: "mid",
  auditsPerYear: 60,
  notableClients: ["Polygon", "LayerZero", "1inch", "Lido", "EigenCloud", "Fuel", "Royco", "Usual", "RISC Zero", "PancakeSwap"],
  deal: { minUsd: 25000, sweetSpotUsd: [30000, 250000] },
  capacity: "available_now",
  icp: { segments: [], stages: ["testnet", "pre_mainnet", "mainnet", "scaling"] },
  exclusions: [],
  competitors: ["Trail of Bits", "OpenZeppelin", "Spearbit", "Cantina", "Zellic", "Halborn", "CertiK", "Cyfrin", "Sherlock", "Code4rena"],
  channels: ["telegram", "email", "x"],
  tone: "technical",
  sampleMessages: [],
  updatedAt: "2026-12-24T00:00:00.000Z",
};
