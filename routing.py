"""X32가 반환한 설정만 사용한다. 불명확한 출력은 연결하지 않는다."""
import math
import re


def name(text):
    match = re.match(r'"([^"]*)"', text)
    return match[1].strip() if match else ''


def source(text):
    match = re.fullmatch(r'"[^"]*"\s+\S+\s+\S+\s+(\d+)', text)
    if match and 1 <= int(match[1]) <= 32:
        return int(match[1])


def card(nodes, number):
    blocks = nodes.get('config/routing/CARD', '').upper().split()
    bank, index = divmod(number - 1, 8)
    if bank >= len(blocks):
        return ''
    block = re.fullmatch(r'(AN|OUT|UOUT)(\d+)-(\d+)', blocks[bank])
    if not block or int(block[3]) != int(block[2])+7:
        return ''
    n = int(block[2])+index
    if block[1] == 'UOUT':
        routes = nodes.get('config/userrout/out', '').split()
        if not 1 <= n <= len(routes) or not routes[n-1].isdigit():
            return ''
        src = int(routes[n-1])
        if 1 <= src <= 32:
            return f'AN{src}'
        return f'OUT{src-168}' if 169 <= src <= 184 else ''
    return block[1]+str(n)


def output(nodes, n):
    text = nodes.get(f'outputs/main/{n:02}', '')
    match = re.fullmatch(r'(\d+|MAIN ?[LR]|(?:MIX)?BUS ?\d+)\s+(\S+)(?:\s+.*)?', text, re.I)
    if not match:
        return '', '확인 불가'
    label = match[1].upper().replace(' ', '').replace('MIX', '')
    if label.isdigit():
        value = int(label)
        label = {1:'MAINL', 2:'MAINR'}.get(value, f'BUS{value-3}' if 4 <= value <= 19 else '')
    if label.startswith('BUS'):
        label = 'BUS'+str(int(label[3:]))
    return label, match[2]


def linked(nodes, n):
    pairs = nodes.get('config/buslink','').split()
    return n % 2 == 1 and n//2 < len(pairs) and pairs[n//2] in ('ON', '1')


def groups(nodes):
    n = 1
    while n <= 16:
        group = [n,n+1] if linked(nodes,n) else [n]
        yield group
        n += len(group)


def broadcast(nodes):
    pairs = []
    for n in range(1,17,2):
        left, right = [name(nodes.get(f'bus/{i:02}/config','')).upper() for i in (n,n+1)]
        if re.fullmatch(r'(PC|BROADCAST|방송)[ -]?L', left) and right == left[:-1]+'R':
            if all(any(output(nodes,j)[0] == f'BUS{i}' for j in range(1,17)) for i in (n,n+1)):
                pairs.append([n,n+1])
    return pairs[0] if len(pairs)==1 else []


def matches(nodes, pair, inputs):
    if not pair:
        return False
    for i,n in zip(inputs,pair):
        match = re.fullmatch(r'OUT(\d+)',card(nodes,i))
        if not match or output(nodes,int(match[1]))[0] != f'BUS{n}':
            return False
    return True


def active(text):
    fields = text.split()
    if len(fields) < 2 or fields[0] != 'ON':
        return False
    try:
        return math.isfinite(float(fields[1]))
    except ValueError:
        return False


def summary(nodes, pair, levels):
    rows = []
    outputs = {}
    for i in range(1,17):
        label, tap = output(nodes,i)
        if label:
            outputs.setdefault(label,[]).append(f'Out {i} · {tap}')
    def describe(label,base,index):
        v = levels[index]
        mix = nodes.get(base+'/mix','확인 불가')
        return f"{label} · {v if v is not None else '—'} dB · {mix} · "+', '.join(outputs.get(label,['미감지']))
    rows.append('Main LR')
    for i,side in enumerate('LR'):
        rows.append(describe('MAIN'+side,'main/st',22+i))
    rows.append('방송 버스' if pair else '방송 버스 미감지')
    for n in pair:
        rows.append(describe(f'BUS{n}',f'bus/{n:02}',n-1))
    monitors = []
    for group in groups(nodes):
        if any(f'BUS{n}' in outputs and re.match(r'^(monitor|mon|모니터)(?=$|[\d -])',
               name(nodes.get(f'bus/{n:02}/config','')),re.I) for n in group):
            monitors.append(' / '.join(describe(f'BUS{n}',f'bus/{n:02}',n-1) for n in group))
    rows.extend(['무대 모니터', *monitors] if monitors else ['무대 모니터 미감지'])
    for i in range(1,9):
        effect = nodes.get(f'fx/{i}', '확인 불가')
        inserts = [key[:-7]+' '+v for key,v in nodes.items() if key.endswith('/insert') and re.search(fr'\bFX{i}[LR]?\b',v,re.I)]
        info = f'FX {i} · {effect}'
        params = nodes.get(f'fx/{i}/par','').split()
        if effect in ('RPLT','ROOM','HALL','PLAT','CHAM') and len(params)>1:
            info += f' · 잔향 {params[1]}초'
        elif effect in ('DLY','3TAP') and len(params)>1:
            info += f" · 지연 {params[1 if effect=='DLY' else 0]} ms"
        sources = nodes.get(f'fx/{i}/source','').split()
        if inserts or i>4 or 'INS' in sources:
            rows.append(info+' · 인서트 '+(', '.join(inserts) or '미감지'))
            continue
        if effect == '확인 불가':
            rows.append(info)
            continue
        returns = [f'fxrtn/{r:02}/mix' for r in (2*i-1,2*i)]
        main = [nodes.get(k,'미감지') for k in returns]
        online = [nodes.get(f'{k}/{b:02}','미감지') for k,b in zip(returns,pair)]
        buses = [int(src[3:]) for src in dict.fromkeys(sources) if re.fullmatch(r'MIX(?:0?[1-9]|1[0-6])',src)]
        sends = [nodes.get(f'bus/{n:02}/mix','') for n in buses]
        if sends:
            info += ' · ' + ', '.join(f'Bus {n}' for n in buses)
            info += ' · 센드 활성' if all(map(active,sends)) else ' · 센드 꺼짐 또는 미확인'
        main_lr = all(len(v.split()) >= 3 and v.split()[2]=='ON' for v in main)
        shared = pair and sends and main_lr and all(map(active, sends+main+online))
        rows.append(info+' · 현장 '+' / '.join(main)+' · 방송 '+(' / '.join(online) or '미감지')+(' · 현장·방송 공유' if shared else ''))
    return rows
