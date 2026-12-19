# Google sign-in setup

The code for "Continue with Google" is already in the app. It stays hidden until you finish the steps below and turn on one environment variable. Email sign-in keeps working. A learner who signs in with Google using the same email as their current account lands in that same account, with their role and progress intact.

You will do this twice, once for production and once for staging. Production is Supabase project `qrtvbclbrumsrwbugvrr`, staging is `bdmrhbbtvzkipqmvkyxe`.

## 1. Create the Google OAuth client

1. Open the Google Cloud console at console.cloud.google.com and pick (or create) a project for BCC Academy sign-in. Use a Google account the organization owns, not a personal one.
2. Go to **APIs & Services, then OAuth consent screen** (newer consoles call it **Google Auth Platform**).
3. Choose **External** as the user type, so learners with school and personal Google accounts can sign in.
4. Fill in the consent screen:
   - **App name:** a neutral name, because both brands share it. See the recommendation in the PR. Do not use a BCC or BGC brand name until that is settled.
   - **User support email** and **developer contact email:** a shared team inbox.
   - **App logo:** a neutral mark, optional.
   - **Authorized domains:** add `supabase.co`, then `wearebcc.org` and `wearebgc.org`. If you add legal pages, they must live on one of these domains.
5. Scopes: add only `openid`, `email` and `profile`. These are non-sensitive, so Google does not require a review.
6. Publish the app. Move the publishing status from **Testing** to **In production**. While it says Testing, only listed test users can sign in.
7. Go to **Credentials, then Create credentials, then OAuth client ID**. Type: **Web application**.
8. Under **Authorized redirect URIs**, add the Supabase callback for each project you are setting up:
   - Production: `https://qrtvbclbrumsrwbugvrr.supabase.co/auth/v1/callback`
   - Staging: `https://bdmrhbbtvzkipqmvkyxe.supabase.co/auth/v1/callback`

   You can leave Authorized JavaScript origins empty. Supabase handles the redirect.
9. Create it, then copy the **Client ID** and **Client secret**. Use one OAuth client per Supabase project, or one client with both callback URLs, whichever you prefer.

## 2. Paste the keys into Supabase

For each project (production, then staging):

1. Open the Supabase dashboard, then **Authentication, then Sign In / Providers, then Google**.
2. Turn **Enable Sign in with Google** on.
3. Paste the **Client ID** and **Client Secret**.
4. Leave **Skip nonce checks** off.
5. Save.

Then check **Authentication, then URL Configuration**. The redirect allow list must already include the app's callback on each host, with a wildcard so the `next` parameter passes. The magic link uses the same list, so it should be set. Confirm these exist:

- `https://learn.wearebcc.org/auth/callback**`
- the BGC host's `/auth/callback**` (for example `https://learn.wearebgc.org/auth/callback**` or `https://community.wearebgc.org/auth/callback**`)

Also confirm **Authentication, then Sign In / Providers, then Allow manual linking** does not need to change. Supabase links a Google sign-in to an existing email account automatically when Google reports the same verified email. That is how current learners keep their records.

## 3. Turn the button on

In Vercel, project `learning-portal`, add this environment variable and redeploy:

```
GOOGLE_SIGN_IN_ENABLED=true
```

Set it for Production once the production keys are in Supabase, and for Preview only if staging keys are in place. Leave it unset or set it to anything else to hide the button. The email link keeps working either way.

## 4. Test it

Use a throwaway Google account, not a real learner's.

1. Open the sign-in page on each host. You should see "Continue with Google" above the email form.
2. Sign in with an account whose email already has a BCC Academy account. You should land in that account with the same role and progress.
3. Cancel on the Google screen. You should come back to the sign-in page with a short message, and the email option should still be there.
4. Check **Authentication, then Users** in Supabase. The existing user should now list both `email` and `google` identities, not a second user.

## If something looks wrong

- **Google says "redirect_uri_mismatch":** the callback URL in step 1.8 does not match the Supabase project exactly.
- **Learners see "Access blocked":** the app is still in Testing, or their school's Google Workspace admin blocks third-party sign-in. The learner can use the email link instead.
- **A second account appeared for someone:** the email on the Google account differs from their existing one. Do not merge accounts by hand; tell the learner which email to use.
- **Button missing after setup:** the environment variable is not set for that environment, or the deploy has not picked it up yet.
