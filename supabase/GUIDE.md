# Créer ton projet Supabase (gratuit), clic par clic

Les noms des boutons de Supabase changent parfois un peu : si un libellé ne correspond pas exactement, prends celui qui y ressemble le plus, ou envoie une capture d'écran à Claude.

## 1. Créer ton compte Supabase
1. Va sur **https://supabase.com** → **Start your project** (ou **Sign in** puis **Sign up**).
2. Le plus simple : **Continue with GitHub** (tu as déjà un compte GitHub). Autorise Supabase. Aucun nouveau mot de passe à créer.
3. Si Supabase te demande de créer une **organisation** : nom `MySupply`, type **Personal**, offre **Free**, puis **Create organization**.

## 2. Créer le projet
1. Clique **New project**.
2. **Name** : `mysupply`.
3. **Database password** (mot de passe de la base) : clique **Generate a password**, puis copie-le et **range-le dans un endroit sûr** (gestionnaire de mots de passe, ou papier).
   - Tu n'en auras presque jamais besoin, et **l'appli ne l'utilise pas du tout**.
   - **Ne le donne jamais à Claude, ne l'écris jamais dans le code ni sur GitHub.**
4. **Region** : choisis la plus proche de la France. Si tu vois **West EU (Paris)**, prends-la. Sinon **West EU (London)** ou **Central EU (Frankfurt)**. Ne choisis pas une région hors d'Europe.
5. **Plan** : **Free**. Si une option du genre « Enable automatic RLS » est proposée, tu peux la laisser cochée (elle protège les futures tables).
6. Clique **Create new project** et attends 1 à 2 minutes (« Setting up project… »).

## 3. Créer la table et les règles de sécurité (une seule fois)
1. Dans le menu de gauche : **SQL Editor** → **New query**.
2. Dans VS Code, ouvre le fichier **`supabase/schema.sql`** de ton projet, fais **Ctrl+A** puis **Ctrl+C**.
3. Colle (**Ctrl+V**) dans l'éditeur SQL de Supabase, puis clique **Run** (ou Ctrl+Entrée).
4. Résultat attendu : **« Success. No rows returned »**. Une erreur en rouge ? Copie-la à Claude.
5. Vérification : menu **Table Editor** → table **`sync_rows`**. Elle doit être marquée **RLS enabled** (sécurité activée).

## 4. Régler la connexion
1. Menu de gauche : **Authentication** → **Sign In / Providers** (ou « Providers »).
2. Ouvre **Email** :
   - **Enable Email provider** : activé.
   - **Confirm email** : **désactivé** (c'est important : il n'y a pas d'e-mail, la connexion se fait par pseudo).
   - **Minimum password length** (si le réglage existe) : **8**.
   - Enregistre (**Save**).
3. Vérifie que les inscriptions sont autorisées (**Allow new users to sign up** activé).

## 5. Retrouver les deux informations à donner à Claude
Tu ne donnes **que ces deux choses** :

**a) L'adresse du projet (URL)**, de la forme `https://abcdefghij.supabase.co`
- En haut de la page du projet, bouton **Connect**, ou **Project Settings** (roue crantée en bas à gauche) → **Data API** / **General** : ligne **Project URL**.

**b) La clé publique**
- **Project Settings** (roue crantée) → **API Keys**.
- Onglet **Publishable and secret API keys** : copie la **Publishable key**, qui commence par **`sb_publishable_`**.
- (Si tu ne vois que l'ancien onglet **Legacy API Keys** : la clé **`anon` `public`**, qui commence par `eyJ`, convient aussi.)

⛔ **Ne copie JAMAIS** la clé **Secret** (`sb_secret_…`) ni la clé **`service_role`** : elles donnent accès à toutes les données de tous les comptes. Si tu les vois, ne les copie pas, ne les envoie pas. Si tu en as copié une par erreur, dis-le tout de suite à Claude : on la change dans Supabase.

Colle à Claude l'URL et la clé publique dans le chat. Claude les place dans `src/lib/supabaseConfig.js`, lance le test de sécurité avec deux comptes d'essai (`npm run test:supabase`) et finalise.

## Après la mise en route
- **Pause du projet gratuit** : après environ 7 jours sans aucune activité, Supabase **met le projet en pause**. Rien n'est effacé : la connexion et la synchronisation sont indisponibles jusqu'à ce que tu ouvres le tableau de bord Supabase et cliques **Restore project** (ou « Resume »). L'appli continue de fonctionner avec les données de ton appareil. Un projet en pause reste restaurable pendant longtemps (environ un an d'après la documentation actuelle). Utiliser l'appli connectée régulièrement évite la pause.
- **Mot de passe oublié** : il n'y a pas de récupération (pas d'e-mail). Garde ta sauvegarde (Révisions → Sauvegarde) comme filet de sécurité.
