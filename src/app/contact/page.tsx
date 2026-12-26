import type { Metadata } from "next";
import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { canonique } from "@/lib/seo";
import { cheminInterneSur } from "@/lib/safe-redirect";
import { siteOrigin } from "@/lib/site";
import { sendEmail } from "@/lib/email";
import {
  CONTACT_DESTINATAIRE,
  estSpamHoneypot,
  MESSAGES_REFUS_TEMPOREL,
  motifRefusTemporel,
  TYPES_CONTACT_CONNECTES,
  validerDemandeContact,
  type DemandeContact,
} from "@/lib/contact";
import {
  adresseIpContact,
  construireEmailContact,
  verifierQuotaCompte,
  verifierQuotaIp,
  type ExpediteurContact,
} from "@/lib/contact-email";
import { nomAffiche } from "@/lib/format";
import { ContactForm } from "@/components/contact-form";

export const metadata: Metadata = {
  ...canonique("/contact"),
  title: "Contact",
  description:
    "Contacter l'équipe Openranking : signaler un bug, donner votre avis, proposer un partenariat ou poser une question.",
};

type ResultatEnvoi = { ok: true } | { ok: false; erreurs: string[] };

async function envoyerMessageContact(demande: DemandeContact): Promise<ResultatEnvoi> {
  "use server";
  try {
    const supabase = (await createClient());
    const {
      data: { user },
    } = await supabase.auth.getUser();

    // Honeypot rempli = bot : faux succès délibéré, rien n'est envoyé et le
    // bot n'apprend pas qu'il a été détecté.
    if (estSpamHoneypot(demande)) return { ok: true };

    const motifTemporel = motifRefusTemporel(demande, Date.now());
    if (motifTemporel) {
      return { ok: false, erreurs: [MESSAGES_REFUS_TEMPOREL[motifTemporel]] };
    }

    // Re-validation serveur complète : la validation client n'est qu'un
    // confort, ne jamais faire confiance au payload (checklist sécurité).
    const erreurs = validerDemandeContact(demande, !!user);
    if (erreurs.length > 0) return { ok: false, erreurs };

    // Quota après validation (une requête invalide ne consomme pas le quota) :
    // 5/h/IP pour le public et 5/h/compte pour bug/feedback authentifiés.
    if (TYPES_CONTACT_CONNECTES.includes(demande.type)) {
      if (!user || !verifierQuotaCompte(user.id)) {
        return { ok: false, erreurs: ["Trop de messages envoyés récemment. Réessayez plus tard."] };
      }
    } else {
      const ip = adresseIpContact(await headers());
      if (!verifierQuotaIp(ip)) {
        return { ok: false, erreurs: ["Trop de messages envoyés récemment. Réessayez plus tard."] };
      }
    }

    // Pour bug/feedback, l'expéditeur est identifié par sa session — jamais
    // par un champ du formulaire.
    let expediteur: ExpediteurContact;
    if (TYPES_CONTACT_CONNECTES.includes(demande.type)) {
      const { data: profil } = await supabase
        .from("users")
        .select("prenom, nom, is_deleted")
        .eq("id", user!.id)
        .single();
      // user.email provient de la session Auth, pas de la copie mutable
      // public.users.email.
      const emailJoueur = user!.email;
      if (!emailJoueur) return { ok: false, erreurs: ["Impossible d'identifier votre compte."] };
      const nom = profil?.prenom?.trim() && profil?.nom?.trim() ? nomAffiche(profil) : undefined;
      expediteur = { nom, email: emailJoueur, userId: user!.id };
    } else {
      expediteur = { email: demande.email!.trim() };
    }

    const { sujet, html, attachments } = construireEmailContact(demande, expediteur, (await siteOrigin()));
    const envoye = await sendEmail(CONTACT_DESTINATAIRE, sujet, html, false, {
      replyTo: expediteur.email,
      attachments,
    });
    if (!envoye) {
      return {
        ok: false,
        erreurs: ["L'envoi a échoué. Réessayez ou écrivez directement à contact@openranking.fr."],
      };
    }
    return { ok: true };
  } catch (err) {
    console.error("[contact] échec de l'envoi :", err);
    return {
      ok: false,
      erreurs: ["L'envoi a échoué. Réessayez ou écrivez directement à contact@openranking.fr."],
    };
  }
}

export default async function ContactPage(props: { searchParams: Promise<{ page?: string }> }) {
  const searchParams = await props.searchParams;
  const supabase = (await createClient());
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Pré-remplissage des types publics quand le joueur est connecté — l'action
  // ci-dessus n'utilise ces valeurs que pour partenariat/autre, où elles
  // restent éditables comme pour un visiteur anonyme.
  let identite: { prenom: string; nom: string; email: string } | null = null;
  if (user) {
    const { data: profil } = await supabase
      .from("users")
      .select("prenom, nom")
      .eq("id", user.id)
      .single();
    identite = {
      prenom: profil?.prenom ?? "",
      nom: profil?.nom ?? "",
      email: user.email ?? "",
    };
  }

  // `?page=` sert au pré-remplissage du champ « Page concernée » (ex. futur
  // lien « Signaler un bug » contextuel) : valeur externe, donc filtrée par
  // cheminInterneSur avant tout usage.
  const pageInitiale = searchParams.page ? cheminInterneSur(searchParams.page) : "";

  return (
    <div className="page page--narrow">
      <div className="page-head page-head--tight">
        <h1 className="page-title">Contact</h1>
      </div>
      <p className="page-intro">
        Une question, un bug, une idée de partenariat ? Écrivez-nous — nous répondons à l&apos;adresse
        associée à votre message.
      </p>
      <ContactForm
        action={envoyerMessageContact}
        connecte={!!user}
        identite={identite}
        pageInitiale={pageInitiale}
        tRendu={Date.now()}
      />
    </div>
  );
}
