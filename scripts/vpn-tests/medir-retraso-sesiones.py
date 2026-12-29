# Mide cuanto tarda una sesion en aparecer y desaparecer en la consulta del administrador (RNF-10).
# Uso: LAB_ADMIN_USER=... LAB_ADMIN_PASS=... python3 scripts/vpn-tests/medir-retraso-sesiones.py
import json,os,subprocess as sp,time,urllib.request as u,random,secrets
API='http://127.0.0.1:4000/api'; IMG='openvpn-hardened:latest'; C='a1lag-c'; V='a1lag_cfg'
env=dict(os.environ,MSYS_NO_PATHCONV='1')
def d(*a,inp=None): return sp.run(['docker',*a],input=inp,capture_output=True,env=env).stdout.decode(errors='replace')
def http(m,p,t=None,b=None,raw=False):
    r=u.Request(API+p,method=m,data=json.dumps(b).encode() if b else None,headers={'Content-Type':'application/json',**({'Authorization':'Bearer '+t} if t else {})})
    s=u.urlopen(r,timeout=60).read().decode(); return s if raw else (json.loads(s) if s else {})
L=http('POST','/auth/login',b={'identifier':os.environ['LAB_ADMIN_USER'],'password':os.environ['LAB_ADMIN_PASS']}); AT=L['access_token']
users=http('GET','/admin/users',AT); users=users if isinstance(users,list) else users.get('users',users.get('items',[]))
for x in users:
    if str(x.get('email','')).startswith(('a1adm-','a1lag-')):
        http('DELETE','/admin/users/'+x['id'],AT); print('borrado usuario de prueba huerfano')
def mtimes(sec):
    seen={n:[] for n in (1,2,3)}; end=time.time()+sec
    while time.time()<end:
        for n in seen:
            m=d('exec',f'cibersistema-openvpn-node{n}','stat','-c','%Y','/run/openvpn-status.log').strip()
            if m and (not seen[n] or seen[n][-1]!=int(m)): seen[n].append(int(m))
        time.sleep(1)
    g=[b-a for v in seen.values() for a,b in zip(v,v[1:])]; return min(g),max(g),len(g)
uid=None
try:
    print('escritura del archivo sin clientes (min,max,n):',mtimes(60),flush=True)
    R=http('POST','/auth/register',b={'email':f'a1lag-{int(time.time())}@example.com','password':'Pr-'+secrets.token_hex(8),'nickname':'a1lag'+secrets.token_hex(2)})
    T=R['access_token']; uid=R['user']['id']
    for _ in range(30):
        try: cfg=http('GET','/vpn/config',T,raw=True); break
        except Exception: time.sleep(1)
    cfg='\n'.join(l for l in cfg.splitlines() if not l.startswith('remote '))+'\nremote cibersistema-haproxy-lb 1194\n'
    d('volume','create',V); d('run','--rm','-i','-v',V+':/cfg','--entrypoint','sh',IMG,'-c','cat > /cfg/c.ovpn',inp=cfg.encode())
    seen=lambda: any(s['user_id']==uid for s in http('GET','/admin/vpn/sessions',AT)['sessions'])
    lag=[]; gone=[]
    for i in range(20):
        time.sleep(random.uniform(0,10))
        d('run','-d','--name',C,'--network','ctf_app_network','--cap-add','NET_ADMIN','--device','/dev/net/tun','-v',V+':/cfg:ro','--entrypoint','sh',IMG,'-c','openvpn --config /cfg/c.ovpn --log /tmp/o.log')
        end=time.time()+60
        while 'Initialization Sequence Completed' not in d('exec',C,'cat','/tmp/o.log'):
            assert time.time()<end,'sin tunel'; time.sleep(0.2)
        t0=time.time()
        while not seen():
            assert time.time()-t0<30,'no aparece'; time.sleep(0.5)
        lag.append(time.time()-t0); d('rm','-f',C); t1=time.time()
        while seen():
            assert time.time()-t1<60,'no desaparece'; time.sleep(0.5)
        gone.append(time.time()-t1); print(i+1,round(lag[-1],1),round(gone[-1],1),flush=True)
    s=sorted(lag); print(f'aparece: min {s[0]:.1f} mediana {s[10]:.1f} max {s[-1]:.1f} s; >5 s: {sum(x>5 for x in s)}, >10 s: {sum(x>10 for x in s)} de {len(s)}; desaparece max {max(gone):.1f} s')
    print('escritura del archivo al final (min,max,n):',mtimes(45))
finally:
    d('rm','-f',C); d('volume','rm','-f',V)
    if uid: http('DELETE','/admin/users/'+uid,AT); print('usuario de prueba borrado')
