-- Category photos may come from freely licensed sources that require attribution (e.g. Wikimedia Commons, CC BY-SA).
-- The credit is shown wherever the photo appears.
alter table categories add column image_credit text check (char_length(image_credit) <= 300);
