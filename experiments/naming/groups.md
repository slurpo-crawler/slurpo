| # | Case | URL | Media type | Setting | Path |
|---|---|---|---|---|---|
| G1a | `/` and `/index.html` (E1, site B) | `https://example.com/` | `text/html` | – | `example.com/index.html` |
| G1b |  | `https://example.com/index.html` | `text/html` | – | `example.com/index~dcacb08db928.html` |
| G2a | The same in a folder | `https://example.com/docs/` | `text/html` | – | `example.com/docs/index.html` |
| G2b |  | `https://example.com/docs/index.html` | `text/html` | – | `example.com/docs/index~ff82eb5f663e.html` |
| G2c |  | `https://example.com/docs/index` | `text/html` | – | `example.com/docs/index~eafa78c89d81.html` |
| G3a | `/a` and `/a.html` | `https://example.com/a` | `text/html` | – | `example.com/a~036cbe16b001.html` |
| G3b |  | `https://example.com/a.html` | `text/html` | – | `example.com/a.html` |
| G4a | `/a`, `/a/` and `/a/b` | `https://example.com/a` | `text/html` | – | `example.com/a.html` |
| G4b |  | `https://example.com/a/` | `text/html` | – | `example.com/a/index.html` |
| G4c |  | `https://example.com/a/b` | `text/html` | – | `example.com/a/b.html` |
| G5a | The same, as folders | `https://example.com/a` | `text/html` | folder | `example.com/a/index~036cbe16b001.html` |
| G5b |  | `https://example.com/a/` | `text/html` | folder | `example.com/a/index.html` |
| G5c |  | `https://example.com/a/b` | `text/html` | folder | `example.com/a/b/index.html` |
| G6a | A file and a folder of one name | `https://example.com/photo.jpg` | `image/jpeg` | – | `example.com/photo.jpg` |
| G6b |  | `https://example.com/photo.jpg/large.jpg` | `image/jpeg` | – | `example.com/photo.jpg_/large.jpg` |
| G7a | Files differing by case | `https://example.com/Logo.png` | `image/png` | – | `example.com/Logo~da67034adaf9.png` |
| G7b |  | `https://example.com/logo.png` | `image/png` | – | `example.com/logo.png` |
| G7c |  | `https://example.com/LOGO.png` | `image/png` | – | `example.com/LOGO~6c8af2e57e53.png` |
| G8a | Folders differing by case | `https://example.com/Docs/a.html` | `text/html` | – | `example.com/docs/a~a57117e230e0.html` |
| G8b |  | `https://example.com/docs/a.html` | `text/html` | – | `example.com/docs/a.html` |
| G8c |  | `https://example.com/DOCS/b.html` | `text/html` | – | `example.com/docs/b.html` |
| G9a | Two Unicode forms | `https://example.com/truy%E1%BB%87n.html` | `text/html` | – | `example.com/truyện.html` |
| G9b |  | `https://example.com/truye%CC%A3%CC%82n.html` | `text/html` | – | `example.com/truyện~6bc776230caa.html` |
| G10a | `:` against `_` | `https://example.com/a:b` | `text/html` | – | `example.com/a_b~afd6220307a0.html` |
| G10b |  | `https://example.com/a_b` | `text/html` | – | `example.com/a_b~a2fa16cde874.html` |
| G10c |  | `https://example.com/a_b.html` | `text/html` | – | `example.com/a_b.html` |
| G11a | Encoded slash against `_` | `https://example.com/a%2Fb.html` | `text/html` | – | `example.com/a_b~44ee9026bb16.html` |
| G11b |  | `https://example.com/a_b.html` | `text/html` | – | `example.com/a_b.html` |
| G12a | Query against a literal `@` | `https://example.com/logo.png?2x` | `image/png` | – | `example.com/logo@2x~2021f2d9b258.png` |
| G12b |  | `https://example.com/logo@2x.png` | `image/png` | – | `example.com/logo@2x.png` |
| G13a | Device name against its safe form | `https://example.com/con.html` | `text/html` | – | `example.com/con_~10315bbbbffe.html` |
| G13b |  | `https://example.com/con_.html` | `text/html` | – | `example.com/con_.html` |
| G14a | Trailing dot | `https://example.com/end.` | `text/html` | – | `example.com/end_~a640904fe36c.html` |
| G14b |  | `https://example.com/end` | `text/html` | – | `example.com/end.html` |
| G14c |  | `https://example.com/end_` | `text/html` | – | `example.com/end_.html` |
| G15a | Port against an underscore | `https://example.com:8080/a.html` | `text/html` | – | `example.com_8080/a~452de6b32986.html` |
| G15b |  | `https://example.com_8080/a.html` | `text/html` | – | `example.com_8080/a.html` |
| G16a | An extension differing by case | `https://example.com/x.JPG` | `image/jpeg` | – | `example.com/x~0b4a95492347.JPG` |
| G16b |  | `https://example.com/x.jpg` | `image/jpeg` | – | `example.com/x.jpg` |
