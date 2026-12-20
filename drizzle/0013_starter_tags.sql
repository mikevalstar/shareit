-- Seed once. Owner edits, deletions and existing assignments survive subsequent starts.
INSERT OR IGNORE INTO tags(name) VALUES
-- Software development
('typescript'), ('javascript'), ('python'), ('rust'), ('go'),
('php'), ('sql'), ('html'), ('css'), ('shell'),
-- Building and maintaining software
('frontend'), ('backend'), ('api'), ('databases'), ('testing'),
('debugging'), ('performance'), ('refactoring'), ('open-source'), ('git'),
-- Infrastructure
('linux'), ('omarchy'), ('docker'), ('networking'), ('security'),
('privacy'), ('backups'), ('deployment'), ('monitoring'), ('self-hosting'),
-- AI and tooling
('ai'), ('language-models'), ('ollama'), ('agents'), ('automation'),
('developer-tools'), ('command-line'), ('editors'), ('hardware'), ('compression'),
-- Product and design
('design'), ('user-experience'), ('accessibility'), ('typography'), ('branding'),
('prototypes'), ('animation'), ('graphics'), ('game-development'), ('web-design'),
-- Work and planning
('research'), ('documentation'), ('tutorials'), ('reference'), ('architecture'),
('roadmap'), ('requirements'), ('feedback'), ('meetings'), ('project-planning'),
-- Photography
('photography'), ('portraits'), ('landscape'), ('wildlife'), ('street-photography'),
('night-photography'), ('lighting'), ('photo-editing'), ('cameras'), ('video'),
-- Outdoors and travel
('travel'), ('itinerary'), ('hiking'), ('camping'), ('nature'),
('mountains'), ('lakes'), ('coast'), ('sunsets'), ('cities'),
-- Food and everyday life
('coffee'), ('espresso'), ('recipes'), ('restaurants'), ('food'),
('family'), ('pets'), ('events'), ('home'), ('fitness'),
-- Culture and interests
('youtube'), ('music'), ('movies'), ('books'), ('gaming'),
('science'), ('space'), ('technology'), ('news'), ('education');
