-- "Start here" page for leadership roles: what needs you now, and the guided tour.
UPDATE roles SET modules = array_prepend('home', modules)
 WHERE code IN ('admin','ceo','cfo','coo','md','cio') AND NOT ('home' = ANY(modules));
