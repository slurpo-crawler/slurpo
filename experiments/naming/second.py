# Second implementation, written from the prose of docs/spec/naming.md, in another language.
import re,unicodedata as U,hashlib,json,sys,itertools
doc=open('../../docs/spec/naming.md').read()
nfc=lambda s:U.normalize('NFC',s)
fold=lambda s:nfc(nfc(s).lower().upper().lower())
b=lambda s:len(s.encode()); u16=lambda s:len(s.encode('utf-16-le'))//2
H=lambda s,n=12:hashlib.sha256(s.encode()).hexdigest()[:n]
types={};alias={}
sec=doc[doc.index('## 4. Media'):doc.index('## 5. Claiming')]; first,second=sec.split('Other spellings:')
for l in first.splitlines():
    c=re.findall('`([^`]+)`',l)
    if l.startswith('| `'): types[c[0]]=c[1:]
for l in second.split('Types that are not')[0].splitlines():
    c=re.findall('`([^`]+)`',l)
    if l.startswith('| `'):
        for x in c[1:]: alias[x]=c[0]
def ext(s):
    i=s.rfind('.')
    if i<1: return None
    e=s[i+1:]
    return (s[:i],e) if re.fullmatch('[A-Za-z0-9]{1,12}',e) and re.search('[A-Za-z]',e) else None
def decode(t):
    raw=bytearray();i=0;tb=t.encode()
    while i<len(tb):
        if tb[i:i+1]==b'%' and re.fullmatch(rb'[0-9A-Fa-f]{2}',tb[i+1:i+3]): raw.append(int(tb[i+1:i+3],16));i+=3
        else: raw.append(tb[i]);i+=1
    try: return raw.decode('utf-8')
    except UnicodeDecodeError: return re.sub('%([0-7][0-9A-Fa-f])',lambda m:chr(int(m[1],16)),t)
def forbid(s): return ''.join('_' if c in '<>:"/\\|?*' or ord(c)<32 or 0x7f<=ord(c)<=0x9f or U.category(c)=='Cn' else c for c in nfc(s))
DEV={'con','prn','aux','nul','conin$','conout$'}|{p+d for p in('com','lpt') for d in '0123456789¹²³'}
def device(s):
    h,d,t=s.partition('.')
    return h+'_'+d+t if h.rstrip(' ').lower() in DEV else s
def clean(s):
    s=forbid(s); k=len(s.rstrip('. ')); s=s[:k]+'_'*(len(s)-k)
    return device(s or '_')
def sn(h): return 3<=u16(h)<=8 and '.' not in h and re.fullmatch('.+~[0-9]+',h,re.S)
def cut(s,mb,mu=10**9):
    while b(s)>mb or u16(s)>mu: s=s[:-1]
    return s
def folder(raw,host=False):
    s=device(fold(clean(raw if host else decode(raw))))
    h,d,t=s.partition('.')
    if sn(h) and '.' not in t and u16(t)<=3: s=h+'_'+d+t
    if s in('_slurpo','_generated','_long') or host and s=='index.html': s+='_'
    if not host and ext(s): s+='_'
    m=100 if host else 200
    return cut(s,m-13)+'~'+H(raw) if b(s)>m else s
def cand(url,mt,setting,page=None):
    url=''.join(c if ord(c)<128 else ''.join('%%%02X'%x for x in c.encode()) for c in url)
    id=url.split('://',1)[1]
    pq,q=(id.split('?',1)+[None])[:2] if '?' in id else (id,None)
    hosttext,_,path=pq.partition('/'); *fs,last=path.split('/')
    t=(mt or '').split(';')[0].strip().lower(); t=alias.get(t,t)
    page=t in('text/html','application/xhtml+xml')
    host=folder(hosttext,True); dirs=[host]+[folder(f) for f in fs]
    text='index' if last=='' else clean(decode(last))
    if page and last!='' and not ext(text) and setting: dirs.append(folder(last)); text='index'
    e=ext(text)
    if t in types: fit=e and e[1].lower() in types[t]; de=types[t][0]
    elif t=='text/plain': fit=e and e[1].lower() not in('html','htm','xhtml','xht'); de='txt'
    else: fit=e; de='bin'
    stem,x=e if fit else (text,de)
    if q is not None:
        d=forbid(decode(q)); stem+='@'+(H(q) if b(d)>64 else d)
    if sn(stem): stem+='_'
    D='/'.join(dirs); name=f'{stem}.{x}'; plain=D+'/'+name
    no=b(name)>200 or u16(plain)>240 or re.search(r'~([0-9a-f]{12}|[0-9a-f]{24})\Z',fold(stem))
    def marked(n):
        tail=f'~{H(id,n)}.{x}'; dd=D; room=240-u16(dd)-1
        if room<60: dd=host+'/_long'; room=240-u16(dd)-1
        return dd+'/'+cut(stem,200-b(tail),room-u16(tail))+tail
    spelled=host+'/'+'/'.join(decode(s) for s in fs+[last])+(f'index.{x}' if last=='' else '')
    return dict(id=id,paths=([] if no else [plain])+[marked(12),marked(24)],rank=(last=='' and q is None,spelled==plain,id.encode()))
def assign(cs):
    # by section 5's plain words: best rank of each contested path wins (iterated), no arrival order
    left={c['id']:(c,0) for c in cs}
    while True:
        want={}
        for c,l in left.values(): want.setdefault(fold(c['paths'][l]),[]).append((c,l))
        clash=[v for v in want.values() if len(v)>1]
        if not clash: return {k:c['paths'][l] for k,(c,l) in left.items()}
        for v in clash:
            w=max(v,key=lambda x:x[0]['rank'])
            for c,l in v:
                if c is not w[0]: left[c['id']]=(c,l+1)
exp=lambda s:re.sub('«(.+?)×([0-9]+)»',lambda m:m[1]*int(m[2]),s).replace('\\|','|')
n=0
for l in doc[doc.index('## 13.'):doc.index('## 14.')].splitlines():
    if not re.match(r'\| \d+ \|',l): continue
    _,no,u,m,s,p,_,_=re.split(r' ?(?<!\\)\| ?',l)[:7]+['']
    got=cand(exp(u.strip()[1:-1]),None if m.strip()=='none' else m.strip()[1:-1],s.strip()=='folder')['paths'][0]
    assert got==exp(p.strip()[1:-1]),(no,got,p); n+=1
g={}
for l in doc[doc.index('## 14.'):doc.index('## Departures')].splitlines():
    if not re.match(r'\| G\d',l): continue
    f=[x.strip() for x in re.split(r'(?<!\\)\|',l)]
    g.setdefault(re.match(r'G\d+',f[1])[0],[]).append((exp(f[3][1:-1]),f[4][1:-1],f[5]=='folder',exp(f[6][1:-1])))
k=0
for v in g.values():
    a=assign([cand(*x[:3]) for x in v])
    for x in v: assert a[x[0].split('://')[1]]==x[3],(x,a); k+=1
print('table rows',n,'collision rows',k,'groups',len(g))
r=0
for line in open('random.jsonl'):
    o=json.loads(line); a=assign([cand(*x) for x in o['in']]); assert a==o['out'],[(i,a[i],o['out'][i]) for i in a if a[i]!=o['out'][i]][:3]; r+=len(a)
print('random assignments equal',r)
