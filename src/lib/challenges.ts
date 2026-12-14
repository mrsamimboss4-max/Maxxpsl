import { randomBytes } from "node:crypto";
import { classifyTierFromTen, getTierLabel, pslToTenScale, tenScaleToPsl } from "@/lib/psl-engine";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type {
  MogChallengeData,
  PslCategoryScores,
  PslTierKey,
  ScaleMode,
} from "@/types/psl";

const ID_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const FALLBACK_PREFIX = "c_";

// Process-local fallback store only used when mog_challenges table has not been migrated yet
const memoryChallenges = new Map<string, MogChallengeData>();

export function generateShortChallengeId(length = 8): string {
  const bytes = randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i++) {
    out += ID_ALPHABET[bytes[i] % ID_ALPHABET.length];
  }
  return out;
}

function encodeFallbackToken(data: Omit<MogChallengeData, "id">): string {
  const compact = [
    data.challengerName.slice(0, 28),
    data.scaleMode === "feminine" ? "f" : "m",
    data.score10.toFixed(1),
    data.percentile.toFixed(1),
    data.categories.harmony.toFixed(1),
    data.categories.dimorphism.toFixed(1),
    data.categories.angularity.toFixed(1),
    data.categories.miscellaneous.toFixed(1),
    data.isPro ? "1" : "0",
  ];
  return (
    FALLBACK_PREFIX +
    Buffer.from(JSON.stringify(compact), "utf8").toString("base64url")
  );
}

function decodeFallbackToken(id: string): MogChallengeData | null {
  if (!id.startsWith(FALLBACK_PREFIX)) return null;
  try {
    const raw = Buffer.from(
      id.slice(FALLBACK_PREFIX.length),
      "base64url"
    ).toString("utf8");
    const arr = JSON.parse(raw) as unknown[];
    if (!Array.isArray(arr) || arr.length < 9) return null;
    const score10 = Number(arr[2]);
    if (!Number.isFinite(score10)) return null;
    const scaleMode: ScaleMode = arr[1] === "f" ? "feminine" : "masculine";
    const tierKey = classifyTierFromTen(score10);
    return {
      id,
      challengerName: String(arr[0] || "Challenger"),
      scaleMode,
      score10,
      pslScore: tenScaleToPsl(score10),
      tierKey,
      tierLabel: getTierLabel(tierKey, scaleMode),
      percentile: Number(arr[3]) || 50,
      categories: {
        harmony: Number(arr[4]) || score10,
        dimorphism: Number(arr[5]) || score10,
        angularity: Number(arr[6]) || score10,
        miscellaneous: Number(arr[7]) || score10,
      },
      isPro: arr[8] === "1",
    };
  } catch {
    return null;
  }
}

export async function createMogChallenge(input: {
  challengerName: string;
  scaleMode: ScaleMode;
  score10: number;
  pslScore: number;
  tierKey: PslTierKey;
  tierLabel: string;
  percentile: number;
  categories: PslCategoryScores;
  isPro: boolean;
}): Promise<MogChallengeData> {
  const shortId = generateShortChallengeId(8);
  const cleanName = input.challengerName.trim().slice(0, 40) || "Challenger";
  const roundedTen = Number(
    Math.min(10, Math.max(0, input.score10)).toFixed(1)
  );
  const roundedPsl = Number(
    Math.min(8, Math.max(1, input.pslScore || tenScaleToPsl(roundedTen))).toFixed(2)
  );

  const challenge: MogChallengeData = {
    id: shortId,
    challengerName: cleanName,
    scaleMode: input.scaleMode === "feminine" ? "feminine" : "masculine",
    score10: roundedTen,
    pslScore: roundedPsl,
    tierKey: input.tierKey,
    tierLabel: input.tierLabel,
    percentile: Number(input.percentile.toFixed(2)),
    categories: {
      harmony: Number(input.categories.harmony.toFixed(1)),
      dimorphism: Number(input.categories.dimorphism.toFixed(1)),
      angularity: Number(input.categories.angularity.toFixed(1)),
      miscellaneous: Number(input.categories.miscellaneous.toFixed(1)),
    },
    isPro: Boolean(input.isPro),
    createdAt: new Date().toISOString(),
  };

  const admin = getSupabaseAdminClient();
  if (admin) {
    const { error } = await admin.from("mog_challenges").insert({
      id: challenge.id,
      challenger_name: challenge.challengerName,
      scale_mode: challenge.scaleMode,
      score_10: challenge.score10,
      psl_score: challenge.pslScore,
      tier_key: challenge.tierKey,
      tier_label: challenge.tierLabel,
      percentile: challenge.percentile,
      harmony: challenge.categories.harmony,
      dimorphism: challenge.categories.dimorphism,
      angularity: challenge.categories.angularity,
      miscellaneous: challenge.categories.miscellaneous,
      is_pro: challenge.isPro,
    });

    if (!error) {
      memoryChallenges.set(challenge.id, challenge);
      return challenge;
    }

    console.error("[challenges] Supabase insert error, using token fallback:", error.message);
  }

  // Fallback self-contained token if Supabase mog_challenges table isn't created yet
  const fallbackId = encodeFallbackToken(challenge);
  const fallbackChallenge = { ...challenge, id: fallbackId };
  memoryChallenges.set(fallbackId, fallbackChallenge);
  return fallbackChallenge;
}

export async function getMogChallengeById(
  id: string
): Promise<MogChallengeData | null> {
  const cleanId = id.trim();
  if (!cleanId) return null;

  const tokenDecoded = decodeFallbackToken(cleanId);
  if (tokenDecoded) return tokenDecoded;

  const memHit = memoryChallenges.get(cleanId);
  if (memHit) return memHit;

  const admin = getSupabaseAdminClient();
  if (!admin) return null;

  const { data, error } = await admin
    .from("mog_challenges")
    .select("*")
    .eq("id", cleanId)
    .maybeSingle();

  if (error || !data) return null;

  const score10 = Number(data.score_10);
  const scaleMode: ScaleMode =
    data.scale_mode === "feminine" ? "feminine" : "masculine";
  const tierKey = (String(data.tier_key || classifyTierFromTen(score10)) as PslTierKey);

  const mapped: MogChallengeData = {
    id: String(data.id),
    challengerName: String(data.challenger_name || "Challenger"),
    scaleMode,
    score10: Number.isFinite(score10) ? score10 : pslToTenScale(Number(data.psl_score) || 4.0),
    pslScore: Number(data.psl_score) || 4.0,
    tierKey,
    tierLabel: String(data.tier_label || getTierLabel(tierKey, scaleMode)),
    percentile: Number(data.percentile) || 50,
    categories: {
      harmony: Number(data.harmony) || 5,
      dimorphism: Number(data.dimorphism) || 5,
      angularity: Number(data.angularity) || 5,
      miscellaneous: Number(data.miscellaneous) || 5,
    },
    isPro: Boolean(data.is_pro),
    createdAt: data.created_at ? String(data.created_at) : undefined,
  };

  memoryChallenges.set(cleanId, mapped);
  return mapped;
}
