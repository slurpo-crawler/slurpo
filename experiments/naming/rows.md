
### Layout, hosts and ports

| # | URL | Media type | Setting | Path | Steps |
|---|---|---|---|---|---|
| 1 | `https://example.com/` | `text/html` | – | `example.com/index.html` | 6, 7 |
| 2 | `http://example.com/` | `text/html` | – | `example.com/index.html` | 1: `http` and `https` share |
| 3 | `https://www.example.com/` | `text/html` | – | `www.example.com/index.html` | 6: `www.` is a separate folder |
| 4 | `https://example.com:8443/a.html` | `text/html` | – | `example.com_8443/a.html` | 6: port |
| 5 | `http://example.com:443/a.html` | `text/html` | – | `example.com_443/a.html` | 6: not the default port of `http` |
| 6 | `https://xn--bcher-kva.example/` | `text/html` | – | `xn--bcher-kva.example/index.html` | 6: IDN stays punycode |
| 7 | `https://xn--truyn-471b.example/a.html` | `text/html` | – | `xn--truyn-471b.example/a.html` | 6: IDN stays punycode |
| 8 | `http://127.0.0.1:8080/a.html` | `text/html` | – | `127.0.0.1_8080/a.html` | 6 |
| 9 | `http://[2001:db8::1]:8080/a.html` | `text/html` | – | `[2001_db8__1]_8080/a.html` | 4, 6: `[` and `]` stay, `:` is replaced |
| 10 | `https://aux.example.com/` | `text/html` | – | `aux_.example.com/index.html` | 4, 6: device name |
| 11 | `https://example.com./` | `text/html` | – | `example.com_/index.html` | 4, 6: trailing dot |
| 12 | `https://_slurpo/` | `text/html` | – | `_slurpo_/index.html` | 6: Slurpo's own name |
| 13 | `https://«a×60».«b×60».example/` | `text/html` | – | `«a×60».«b×26»~596f2880f0f0/index.html` | 6: host over 100 bytes |

### Folders and pages

| # | URL | Media type | Setting | Path | Steps |
|---|---|---|---|---|---|
| 14 | `https://example.com/docs/` | `text/html` | – | `example.com/docs/index.html` | 7 |
| 15 | `https://example.com/docs/` | `text/html` | folder | `example.com/docs/index.html` | 7: setting has no effect here |
| 16 | `https://example.com/docs/intro` | `text/html` | – | `example.com/docs/intro.html` | 8 |
| 17 | `https://example.com/docs/intro` | `text/html` | folder | `example.com/docs/intro/index.html` | 8: as folder |
| 18 | `https://example.com/docs/intro.html` | `text/html` | – | `example.com/docs/intro.html` | 8: extension fits |
| 19 | `https://example.com/docs/intro.html` | `text/html` | folder | `example.com/docs/intro.html` | 8: has an extension |
| 20 | `https://example.com/docs/intro.htm` | `text/html` | – | `example.com/docs/intro.htm` | 8: extension fits |
| 21 | `https://example.com/INDEX.HTML` | `text/html` | – | `example.com/INDEX.HTML` | 8: file names keep their case |
| 22 | `https://example.com/index.html` | `text/html` | – | `example.com/index.html` | 8: E1, on its own |
| 23 | `https://example.com/Docs/API/Intro.html` | `text/html` | – | `example.com/docs/api/Intro.html` | 5: folders are folded, files are not |
| 24 | `https://example.com/a//b.html` | `text/html` | – | `example.com/a/_/b.html` | 4: empty segment |
| 25 | `https://example.com//` | `text/html` | – | `example.com/_/index.html` | 4, 7: empty segment |
| 26 | `https://example.com/story/2/` | `text/html` | – | `example.com/story/2/index.html` | 7: E1, site A chapter |
| 27 | `https://example.com/v1.2` | `text/html` | – | `example.com/v1.2.html` | 8: `2` is not an extension |
| 28 | `https://example.com/v1.2/notes` | `text/html` | – | `example.com/v1.2/notes.html` | 5: `2` is not an extension |
| 29 | `https://example.com/v1.2` | `text/html` | folder | `example.com/v1.2/index.html` | 8: as folder |
| 30 | `https://example.com/jquery.js/readme.txt` | `text/plain` | – | `example.com/jquery.js_/readme.txt` | 5: folder that looks like a file |
| 31 | `https://example.com/index.php/2020/post` | `text/html` | – | `example.com/index.php_/2020/post.html` | 5: folder that looks like a file |
| 32 | `https://example.com/.well-known/security.txt` | `text/plain` | – | `example.com/.well-known/security.txt` | 5: a leading dot is not an extension |
| 33 | `https://example.com/_generated/a.png` | `image/png` | – | `example.com/_generated_/a.png` | 5: Slurpo's own name |
| 34 | `https://example.com/api/` | `application/json` | – | `example.com/api/index.json` | 7: type gives the extension |

### Extension and media type

| # | URL | Media type | Setting | Path | Steps |
|---|---|---|---|---|---|
| 35 | `https://example.com/page.php` | `text/html` | – | `example.com/page.php.html` | 8: wrong extension |
| 36 | `https://example.com/page.php` | `text/html` | folder | `example.com/page.php.html` | 8: has an extension |
| 37 | `https://example.com/photo.jpg` | `image/jpeg` | – | `example.com/photo.jpg` | 8 |
| 38 | `https://example.com/IMG_2031.JPG` | `image/jpeg` | – | `example.com/IMG_2031.JPG` | 8: compared without case, kept as written |
| 39 | `https://example.com/photo.jpg` | `image/webp` | – | `example.com/photo.jpg.webp` | 8: wrong extension |
| 40 | `https://example.com/photo` | `image/jpg` | – | `example.com/photo.jpg` | 8: other spelling of `image/jpeg` |
| 41 | `https://example.com/avatar/123` | `image/png` | – | `example.com/avatar/123.png` | 8: no extension |
| 42 | `https://example.com/style.css` | `text/css; charset=UTF-8` | – | `example.com/style.css` | 8: parameters dropped |
| 43 | `https://example.com/style.php` | `text/css` | – | `example.com/style.php.css` | 8: wrong extension |
| 44 | `https://example.com/app.js` | `application/javascript` | – | `example.com/app.js` | 8: other spelling |
| 45 | `https://example.com/app.js.map` | `application/json` | – | `example.com/app.js.map` | 8 |
| 46 | `https://example.com/archive.tar.gz` | `application/gzip` | – | `example.com/archive.tar.gz` | 8: only the last extension counts |
| 47 | `https://example.com/LICENSE` | `text/plain` | – | `example.com/LICENSE.txt` | 8: no extension |
| 48 | `https://example.com/readme.md` | `text/plain` | – | `example.com/readme.md` | 8: plain text keeps its extension |
| 49 | `https://example.com/page.html` | `text/plain` | – | `example.com/page.html.txt` | 8: plain text never becomes a page |
| 50 | `https://example.com/setup.exe` | `application/octet-stream` | – | `example.com/setup.exe` | 8: general type |
| 51 | `https://example.com/download` | `application/octet-stream` | – | `example.com/download.bin` | 8: general type, no extension |
| 52 | `https://example.com/data.xyz` | none | – | `example.com/data.xyz` | 8: no media type |
| 53 | `https://example.com/data` | none | – | `example.com/data.bin` | 8: no media type, no extension |
| 54 | `https://example.com/report.docx` | `application/zip` | – | `example.com/report.docx` | 8 |
| 55 | `https://example.com/.htaccess` | `text/plain` | – | `example.com/.htaccess.txt` | 8: a leading dot is not an extension |

### Vietnamese and other Unicode

| # | URL | Media type | Setting | Path | Steps |
|---|---|---|---|---|---|
| 56 | `https://example.com/truyen-ma/ngoi-nha-hoang/` | `text/html` | – | `example.com/truyen-ma/ngoi-nha-hoang/index.html` | 7 |
| 57 | `https://example.com/truy%E1%BB%87n-ma/ng%C3%B4i-nh%C3%A0-hoang/` | `text/html` | – | `example.com/truyện-ma/ngôi-nhà-hoang/index.html` | 3: decoded |
| 58 | `https://example.com/truyện-ma/ngôi-nhà-hoang/` | `text/html` | – | `example.com/truyện-ma/ngôi-nhà-hoang/index.html` | 1, 3: same result as the row above |
| 59 | `https://example.com/Truy%E1%BB%87n%20c%C6%B0%E1%BB%9Di/%C4%90%E1%BB%93ng%20h%E1%BB%93` | `text/html` | – | `example.com/truyện cười/Đồng hồ.html` | 3, 5, 8: folder folded, file kept |
| 60 | `https://example.com/truye%CC%A3%CC%82n.html` | `text/html` | – | `example.com/truyện.html` | 4: written as NFC |
| 61 | `https://example.com/%E1%BA%A2nh-1.jpg` | `image/jpeg` | – | `example.com/Ảnh-1.jpg` | 3 |
| 62 | `https://example.com/tim-kiem?q=ma%20tr%C6%A1i` | `text/html` | – | `example.com/tim-kiem@q=ma trơi.html` | 9: decoded |
| 63 | `https://example.com/stra%C3%9Fe/a.html` | `text/html` | – | `example.com/strasse/a.html` | 5: folder folded |
| 64 | `https://example.com/%E7%89%A9%E8%AA%9E/%E7%AC%AC%E4%B8%80%E8%A9%B1` | `text/html` | – | `example.com/物語/第一話.html` | 3 |
| 65 | `https://example.com/%F0%9F%91%BB.html` | `text/html` | – | `example.com/👻.html` | 3 |
| 66 | `https://example.com/caf%E9.html` | `text/html` | – | `example.com/caf%E9.html` | 3: not UTF-8 |
| 67 | `https://example.com/caf%E9%20noir.html` | `text/html` | – | `example.com/caf%E9 noir.html` | 3: not UTF-8, ASCII still decoded |
| 68 | `https://example.com/a%CD%B8b.html` | `text/html` | – | `example.com/a_b.html` | 4: unassigned code point |

### Names Windows cannot hold

| # | URL | Media type | Setting | Path | Steps |
|---|---|---|---|---|---|
| 69 | `https://example.com/CON` | `text/html` | – | `example.com/CON_.html` | 4: device name |
| 70 | `https://example.com/con.html` | `text/html` | – | `example.com/con_.html` | 4: device name with extension |
| 71 | `https://example.com/nul.tar.gz` | `application/gzip` | – | `example.com/nul_.tar.gz` | 4: device name before the first dot |
| 72 | `https://example.com/aux/a.html` | `text/html` | – | `example.com/aux_/a.html` | 4: device name |
| 73 | `https://example.com/COM1/LPT9.txt` | `text/plain` | – | `example.com/com1_/LPT9_.txt` | 4: device names |
| 74 | `https://example.com/console.html` | `text/html` | – | `example.com/console.html` | 4: not a device name |
| 75 | `https://example.com/com10` | `text/html` | – | `example.com/com10.html` | 4: not a device name |
| 76 | `https://example.com/con?x=1` | `text/html` | – | `example.com/con_@x=1.html` | 4, 9 |
| 77 | `https://example.com/a:b` | `text/html` | – | `example.com/a_b.html` | 4: `:` |
| 78 | `https://example.com/wiki/Category:Ghosts` | `text/html` | – | `example.com/wiki/Category_Ghosts.html` | 4: `:` |
| 79 | `https://example.com/a%3Cb%3E%22c%22%7Cd%2A.html` | `text/html` | – | `example.com/a_b__c__d_.html` | 4: forbidden characters |
| 80 | `https://example.com/a%2Fb.html` | `text/html` | – | `example.com/a_b.html` | 4: encoded slash |
| 81 | `https://example.com/a%5Cb.html` | `text/html` | – | `example.com/a_b.html` | 4: encoded backslash |
| 82 | `https://example.com/a%3Fb.html` | `text/html` | – | `example.com/a_b.html` | 4: encoded question mark |
| 83 | `https://example.com/..%2F..%2Fetc%2Fpasswd` | `text/plain` | – | `example.com/.._.._etc_passwd.txt` | 4: no way out of the mirror |
| 84 | `https://example.com/a%00b%1F.html` | `text/html` | – | `example.com/a_b_.html` | 4: control characters |
| 85 | `https://example.com/a%0Ab.html` | `text/html` | – | `example.com/a_b.html` | 4: control character |
| 86 | `https://example.com/end.` | `text/html` | – | `example.com/end_.html` | 4: trailing dot |
| 87 | `https://example.com/end.../a.html` | `text/html` | – | `example.com/end___/a.html` | 4: trailing dots |
| 88 | `https://example.com/end%20` | `text/html` | – | `example.com/end_.html` | 4: trailing space |
| 89 | `https://example.com/end.%20./a.html` | `text/html` | – | `example.com/end___/a.html` | 4: trailing dots and spaces |
| 90 | `https://example.com/.../a.html` | `text/html` | – | `example.com/___/a.html` | 4: only dots |
| 91 | `https://example.com/%20lead.html` | `text/html` | – | `example.com/ lead.html` | 4: a leading space is kept |
| 92 | `https://example.com/progra~1/a.html` | `text/html` | – | `example.com/progra~1_/a.html` | 5: Windows short name |
| 93 | `https://example.com/abc~1.js` | `text/javascript` | – | `example.com/abc~1_.js` | 10: Windows short name |
| 94 | `https://example.com/--help;%20rm%20-rf%20x%20%25s%20[0].png` | `image/png` | – | `example.com/--help; rm -rf x %s [0].png` | 3: hostile but valid |
| 95 | `https://example.com/100%25.html` | `text/html` | – | `example.com/100%.html` | 3 |
| 96 | `https://example.com/100%2525.html` | `text/html` | – | `example.com/100%25.html` | 3: decoded once |

### Query strings

| # | URL | Media type | Setting | Path | Steps |
|---|---|---|---|---|---|
| 97 | `https://example.com/list?page=2` | `text/html` | – | `example.com/list@page=2.html` | 9 |
| 98 | `https://example.com/?page=2` | `text/html` | – | `example.com/index@page=2.html` | 7, 9 |
| 99 | `https://example.com/list.php?page=2&sort=az` | `text/html` | – | `example.com/list.php@page=2&sort=az.html` | 8, 9 |
| 100 | `https://example.com/list?page=2` | `text/html` | folder | `example.com/list/index@page=2.html` | 8, 9 |
| 101 | `https://example.com/style.css?ver=6.4.2` | `text/css` | – | `example.com/style@ver=6.4.2.css` | 9: before the extension |
| 102 | `https://example.com/photo.jpg?w=300` | `image/webp` | – | `example.com/photo.jpg@w=300.webp` | 8, 9 |
| 103 | `https://example.com/get?file=a.js` | `text/plain` | – | `example.com/get@file=a.js.txt` | 9: the query never gives the extension |
| 104 | `https://example.com/a?next=/b/c?d` | `text/html` | – | `example.com/a@next=_b_c_d.html` | 4, 9: forbidden characters |
| 105 | `https://example.com/a?` | `text/html` | – | `example.com/a@.html` | 9: empty query |
| 106 | `https://example.com/a?q=caf%E9` | `text/html` | – | `example.com/a@q=caf%E9.html` | 3, 9: not UTF-8 |
| 107 | `https://example.com/a?«q×64»` | `text/html` | – | `example.com/a@«q×64».html` | 9: 64 bytes, kept |
| 108 | `https://example.com/a?«q×65»` | `text/html` | – | `example.com/a@2b6c3f7f12b1.html` | 9: 65 bytes, hashed |
| 109 | `https://example.com/a?q=«%E1%BB%87×21»` | `text/html` | – | `example.com/a@1e77d7a78630.html` | 9: 65 bytes after decoding, hashed |
| 110 | `https://example.com/admin-ajax.php?action=load&token=«0×300»` | `application/json` | – | `example.com/admin-ajax.php@292cedacad68.json` | 8, 9: hashed |

### Long names and paths

| # | URL | Media type | Setting | Path | Steps |
|---|---|---|---|---|---|
| 111 | `https://example.com/«a×195»` | `text/html` | – | `example.com/«a×195».html` | 10: exactly 200 bytes, kept |
| 112 | `https://example.com/«a×196»` | `text/html` | – | `example.com/«a×182»~a12efecd919f.html` | 10, 11: 201 bytes, cut |
| 113 | `https://example.com/«a×300».html` | `text/html` | – | `example.com/«a×182»~c9c17db4e2d5.html` | 10, 11: 300-character name |
| 114 | `https://example.com/«b×300».jpeg` | `image/jpeg` | – | `example.com/«b×182»~dd5c6c618041.jpeg` | 10, 11: 300-character name |
| 115 | `https://example.com/«%E1%BB%87×65»` | `text/html` | – | `example.com/«ệ×65».html` | 10: 200 bytes, kept |
| 116 | `https://example.com/«%E1%BB%87×66»` | `text/html` | – | `example.com/«ệ×60»~e637126e46ea.html` | 10, 11: cut between characters |
| 117 | `https://example.com/«c×200»/a.html` | `text/html` | – | `example.com/«c×200»/a.html` | 5: 200 bytes, kept |
| 118 | `https://example.com/«c×201»/a.html` | `text/html` | – | `example.com/«c×187»~36f8c1faac4b/a.html` | 5: 201 bytes, cut |
| 119 | `https://example.com/«d×100»/«e×122».html` | `text/html` | – | `example.com/«d×100»/«e×122».html` | 10: exactly 240, kept |
| 120 | `https://example.com/«d×100»/«e×123».html` | `text/html` | – | `example.com/«d×100»/«e×109»~84e9e0457075.html` | 10, 11: 241, cut to fit |
| 121 | `https://example.com/«f/×120»a.html` | `text/html` | – | `example.com/_long/a~ee1e28e19744.html` | 10, 11: no room, so `_long` |
| 122 | `https://example.com/a~0123456789ab.html` | `text/html` | – | `example.com/a~0123456789ab~ae5685534abc.html` | 10, 11: looks like a marked name |
| 123 | `https://example.com/_long/a.html` | `text/html` | – | `example.com/_long_/a.html` | 5: Slurpo's own name |
