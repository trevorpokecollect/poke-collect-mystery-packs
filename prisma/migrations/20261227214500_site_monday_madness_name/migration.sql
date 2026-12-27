-- The Madness Box is now "Monday Madness" (Trevor, Dec 27 2026: "Can you rename it 'Monday Madness' instead"). Its id stays.
-- The label is the small line above the name, with the time left ("Mystery Box · 7h 20m Left"), like the Booster Mystery Box's.
UPDATE "SitePack" SET "title" = 'Monday Madness', "limitedLabel" = CASE WHEN "limitedLabel" IS NULL THEN NULL ELSE 'Mystery Box' END WHERE "id" = 'madness-box';
