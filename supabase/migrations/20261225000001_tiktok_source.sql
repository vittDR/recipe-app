-- Recipes imported from a TikTok video's caption. Like Instagram ones they
-- land in the household's 'our_import' collection (recipes.collection).
alter type public.recipe_source add value if not exists 'tiktok' after 'instagram';
