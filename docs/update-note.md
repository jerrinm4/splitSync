# Update note: person wallets and sponsors

Branch: `feat/person-wallets-and-sponsors`

## 1. Database

**Already done on the live project on December 31, 2026.** Nothing to do there.

For another Supabase project (a copy or a test project), do this before publishing the app. Choose one way:

- **In the browser:** open the project in Supabase, then **SQL Editor**. Paste everything from `supabase/migrations/20261230000001_person_wallets_and_sponsors.sql` and press **Run**. Run it only once.
- **In the terminal** (Supabase CLI 3):

  ```sh
  npx supabase login
  npx supabase link --project-ref <project-ref>
  npx supabase db push --dry-run --remote
  npx supabase db push --remote
  ```

  The third line only shows what would be applied. Continue if it lists only the file above.

The update adds one empty column and one function. It changes no saved data, and the older app keeps working with it.

## 2. Merge

Merging to `main` publishes the app: Cloudflare builds it by itself.

1. On GitHub, open **Pull requests → New pull request**. Base: `main`, compare: `feat/person-wallets-and-sponsors`.
2. Wait for the checks, about 25 minutes. The check named **check** can be red because of `e2e/drafts.spec.ts:106`. That test also fails on `main`: it needs the built app, and GitHub tests the development version. If any other test failed, look at it first.
3. Press **Merge pull request**.

Or in the terminal:

```sh
git switch main
git pull
git merge feat/person-wallets-and-sponsors
git push
```

## 3. After it is live

1. Open the app and accept the update message.
2. Open one event and compare **To collect** and **To give back** with what you know.
3. Open one shared link and check that it loads.
4. Tell the group that some balances changed. Money given to a person now counts against what they paid for; before, it did not.

## If something is wrong

Undo the merge on GitHub with **Revert** on the pull request. Leave the database as it is: the older app works with it.
