-- Every role now has its own home screen (server/home/views.js), so every role with a view gets the home module.
UPDATE roles SET modules = array_prepend('home', modules)
 WHERE code IN ('doctor','nurse','reception','security') AND NOT ('home' = ANY(modules));
