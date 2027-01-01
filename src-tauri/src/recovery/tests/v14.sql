-- Schema and synthetic records exported from the Polka 1.4.0 release server.
-- The local identity and cover digests use deterministic test values.
PRAGMA user_version=3;
PRAGMA foreign_keys=OFF;
BEGIN TRANSACTION;
CREATE TABLE folders(id INTEGER PRIMARY KEY AUTOINCREMENT,parent INTEGER REFERENCES folders(id) ON DELETE SET NULL,name TEXT NOT NULL);
INSERT INTO folders VALUES(1,NULL,'History');
CREATE TABLE items(
            id INTEGER PRIMARY KEY AUTOINCREMENT,folder INTEGER REFERENCES folders(id) ON DELETE SET NULL,
            kind TEXT NOT NULL,title TEXT NOT NULL,url TEXT NOT NULL DEFAULT '',canonical TEXT NOT NULL DEFAULT '',
            body TEXT NOT NULL DEFAULT '',description TEXT NOT NULL DEFAULT '',filename TEXT NOT NULL DEFAULT '',
            attachment TEXT NOT NULL DEFAULT '',cover TEXT NOT NULL DEFAULT '',size INTEGER NOT NULL DEFAULT 0,
            state TEXT NOT NULL DEFAULT 'ready',created INTEGER NOT NULL,updated INTEGER NOT NULL,
            trashed INTEGER NOT NULL DEFAULT 0,manual INTEGER NOT NULL DEFAULT 0, original_cover TEXT NOT NULL DEFAULT '');
INSERT INTO items VALUES(1,1,'note','Заметка 1.4.0','','','Заметка 1.4.0','','','','0bfb25b74df39181b8201d66399ac7ca0b90d6f3a0726f96eb6f39bcde3e425e',0,'ready',1798837764453,1798837764476,0,2,'3ebc4089517fc8051e504689df25e88c600fd3d18ffc29beb08e6a2cd1236350');
INSERT INTO items VALUES(2,1,'link','example.invalid','https://example.invalid/lesson','https://example.invalid/lesson','Original caption','','','','',0,'ready',1798837764454,1798837764454,0,0,'');
INSERT INTO items VALUES(3,1,'file','text.txt','','','','','text.txt','6537cd2d8270c9a68b3aad7b04d96948b37c2b19d13a3e175c96346507182c95','',37,'ready',1798837764461,1798837764461,0,0,'');
INSERT INTO items VALUES(4,NULL,'note','Removed','','','Removed','','','','',0,'ready',1798837764478,1798837764478,1798837764479,0,'');
CREATE TABLE plans(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL UNIQUE);
INSERT INTO plans VALUES(1,'На сегодня');
INSERT INTO plans VALUES(2,'Test');
CREATE TABLE steps(plan INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,item INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,position INTEGER NOT NULL,done INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(plan,item));
INSERT INTO steps VALUES(2,2,1,1);
INSERT INTO steps VALUES(2,1,2,0);
INSERT INTO steps VALUES(2,3,3,0);
CREATE TABLE prefs(name TEXT PRIMARY KEY,value INTEGER NOT NULL);
INSERT INTO prefs VALUES('previews',0);
INSERT INTO prefs VALUES('agents',2);
INSERT INTO prefs VALUES('fragment_times',1);
CREATE TABLE boards(
        id INTEGER PRIMARY KEY AUTOINCREMENT, scope INTEGER NOT NULL, name TEXT NOT NULL, version INTEGER NOT NULL,
        scene TEXT NOT NULL, UNIQUE(scope,name));
INSERT INTO boards VALUES(1,1,'Board',1798837764482,'{"nodes":[{"id":"file","kind":"card","x":0.0,"y":0.0,"w":120.0,"h":180.0,"item":3,"text":"","tone":"","weight":0.0,"points":[]},{"id":"url","kind":"card","x":220.0,"y":0.0,"w":120.0,"h":180.0,"item":2,"text":"","tone":"","weight":0.0,"points":[]},{"id":"note","kind":"note","x":92.0,"y":36.0,"w":155.0,"h":100.0,"item":0,"text":"Заметка доски","tone":"","weight":0.0,"points":[]}],"edges":[{"id":"connection","from":"file","to":"url","start":"","end":"","text":"edge","tone":"","dashed":false,"plain":false}]}');
CREATE TABLE shelf_order(scope INTEGER PRIMARY KEY, version INTEGER NOT NULL, ids TEXT NOT NULL);
INSERT INTO shelf_order VALUES(1,1798837764481,'[3,2,1]');
CREATE TABLE library_info(id INTEGER PRIMARY KEY, identity TEXT NOT NULL);
INSERT INTO library_info VALUES(1,'local-test-profile');
CREATE TABLE board_cards(
            board INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
            item INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
            PRIMARY KEY(board,item)) WITHOUT ROWID;
INSERT INTO board_cards VALUES(1,2);
INSERT INTO board_cards VALUES(1,3);
CREATE TABLE board_done(
            board INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
            item INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
            PRIMARY KEY(board,item)) WITHOUT ROWID;
INSERT INTO board_done VALUES(1,3);
DELETE FROM sqlite_sequence;
INSERT INTO sqlite_sequence VALUES('plans',2);
INSERT INTO sqlite_sequence VALUES('folders',1);
INSERT INTO sqlite_sequence VALUES('items',4);
INSERT INTO sqlite_sequence VALUES('boards',1);
CREATE TRIGGER index_board AFTER INSERT ON boards BEGIN
             INSERT INTO board_cards(board,item)
             SELECT new.id, json_extract(n.value,'$.item') FROM json_each(new.scene,'$.nodes') n
                WHERE json_extract(n.value,'$.kind')='card';
         END;
CREATE TRIGGER reindex_board AFTER UPDATE OF scene ON boards BEGIN
             DELETE FROM board_cards WHERE board=old.id;
             INSERT INTO board_cards(board,item)
             SELECT new.id, json_extract(n.value,'$.item') FROM json_each(new.scene,'$.nodes') n
                WHERE json_extract(n.value,'$.kind')='card';
         END;
CREATE TRIGGER prune_board_done AFTER UPDATE OF scene ON boards
         WHEN EXISTS(SELECT 1 FROM board_done WHERE board=NEW.id) BEGIN
            DELETE FROM board_done WHERE board=NEW.id AND item NOT IN (
                SELECT json_extract(n.value,'$.item') FROM json_each(NEW.scene,'$.nodes') n
                WHERE json_extract(n.value,'$.kind')='card' AND json_type(n.value,'$.item')='integer'
            );
         END;
CREATE UNIQUE INDEX distinct_folder ON folders(coalesce(parent,0),name);
CREATE UNIQUE INDEX distinct_url ON items(canonical) WHERE canonical<>'' AND trashed=0;
CREATE INDEX by_folder ON items(folder,trashed);
CREATE INDEX by_recent ON items(created,id,folder,kind) WHERE trashed=0;
CREATE INDEX by_plan_position ON steps(plan, position);
CREATE INDEX steps_by_item ON steps(item);
CREATE INDEX by_state ON items(state,trashed);
CREATE INDEX by_attachment ON items(attachment) WHERE trashed=0;
CREATE INDEX boards_by_card ON board_cards(item);
CREATE INDEX board_done_by_item ON board_done(item);
COMMIT;
