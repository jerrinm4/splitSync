# Update note: given money and own money

Branch: `feat/given-and-own-money`

The live app keeps working after step 1, but shared links can show different balances than admins see until step 2 is done. So merge soon after.

## 1. Database

**Already done on the live project on December 31, 2026.** Nothing to do there. Go to step 2.

For another Supabase project (a copy or a test project), apply it **before** the merge. Without it, the new app would save an expense that is split between given and own money as own money only.

Choose one way:

- **In the browser:** open the project in Supabase, then **SQL Editor**. Paste everything from `supabase/migrations/20261231000001_given_and_own_money.sql` and press **Run**. Run it only once.
- **In the terminal** (Supabase CLI 3):

  ```sh
  npx supabase login
  npx supabase link --project-ref <project-ref>
  npx supabase db push --dry-run --remote
  npx supabase db push --remote
  ```

  The third line only shows what would be applied. Continue if it lists only the file above.

The update adds one empty column, lets several people use given money for one expense, and replaces the functions that save expenses and work out given money. It changes no saved data.

## 2. Merge

Merging to `main` publishes the app: Cloudflare builds it by itself.

1. On GitHub, open **Pull requests → New pull request**. Base: `main`, compare: `feat/given-and-own-money`.
2. Wait for the checks, about 25 minutes. The check named **check** can be red because of `e2e/drafts.spec.ts:106`. That test also fails on `main`: it needs the built app, and GitHub tests the development version. If any other test failed, look at it first.
3. Press **Merge pull request**.

Or in the terminal:

```sh
git switch main
git pull
git merge feat/given-and-own-money
git push
```

## 3. After it is live

1. Open the app and accept the update message.
2. Open the page of someone who was given money. Compare **Own money** and **Given money** with what you know.
3. Look at expenses that were added with the version before this one and paid by someone who had given money. They count as own money. If given money paid, edit the expense and choose **Given money** under *Paid with*.
4. If money was given to someone only to pay back what they paid too much, press **Settle** on their page. That records it as given back.
5. Open one shared link and check that it loads.

## If something is wrong

Undo the merge on GitHub with **Revert** on the pull request. Leave the database as it is: the older app works with it.
