"use server";

import { createClient } from "@/lib/supabase/server";
import { normaliserEndpointPush } from "@/lib/push-endpoint";

type Resultat = { ok: true } | { ok: false; erreur: string };

function abonnementValide(input: { endpoint: string; p256dh: string; auth: string }): string | null {
  if (!normaliserEndpointPush(input.endpoint)) return "Adresse d'abonnement invalide.";
  if (!cleValide(input.p256dh, 16) || !cleValide(input.auth, 8)) return "Clé d'abonnement invalide.";
  return null;
}

function cleValide(valeur: string, min: number): boolean {
  return valeur.length >= min && valeur.length <= 200 && /^[A-Za-z0-9_=-]+$/.test(valeur);
}

async function joueurConnecte(): Promise<{ id: string } | null> {
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user ? { id: user.id } : null;
}

/** Enregistre l'abonnement de cet appareil pour le joueur de la session. */
export async function enregistrerAbonnementPush(input: {
  endpoint: string;
  p256dh: string;
  auth: string;
}): Promise<Resultat> {
  const joueur = await joueurConnecte();
  if (!joueur) return { ok: false, erreur: "Vous n'êtes plus connecté(e)." };
  const erreur = abonnementValide(input);
  if (erreur) return { ok: false, erreur };

  const supabase = await createClient();
  const { error } = await supabase.rpc("enregistrer_abonnement_push", {
    p_endpoint: normaliserEndpointPush(input.endpoint),
    p_p256dh: input.p256dh,
    p_auth: input.auth,
  });
  if (error) {
    console.error("[push] enregistrement :", error.message);
    return { ok: false, erreur: "Impossible d'enregistrer cet appareil." };
  }
  return { ok: true };
}

/** Retire l'abonnement de cet appareil, s'il appartient au joueur connecté. */
export async function retirerAbonnementPush(endpoint: string): Promise<Resultat> {
  const joueur = await joueurConnecte();
  if (!joueur) return { ok: false, erreur: "Vous n'êtes plus connecté(e)." };
  if (abonnementValide({ endpoint, p256dh: "a".repeat(16), auth: "a".repeat(8) })) {
    return { ok: false, erreur: "Adresse d'abonnement invalide." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("retirer_abonnement_push", {
    p_endpoint: normaliserEndpointPush(endpoint),
  });
  if (error) {
    console.error("[push] retrait :", error.message);
    return { ok: false, erreur: "Impossible de retirer cet appareil." };
  }
  return { ok: true };
}
