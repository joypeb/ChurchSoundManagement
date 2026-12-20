# 2026-12-20 세션 01 — 무선 X32·UMIK-1 실기 조회 및 메인화면 프로토타입 실데이터 반영
tags: [idea] [decision]
links: ideas/2026-12-18_main-screen.md, prototypes/main-screen.html

- [idea] 실기 X32(192.168.0.75, FW 4.06) 읽기 전용 OSC로 채널 설정·/headamp(HA Gain/+48V)·EQ·컴프·인서트·FX 1–8·실시간 미터/GR(/meters/1,2,6) 및 내장 RTA(/meters/15) 조회를 확인하고 방송 버스를 Bus 11–12(PC-L/PC-R), Main LR 인서트를 FX 8 GEQ로 확정 → ideas/2026-12-18_main-screen.md
- [decision] X-USB 미연결 시에도 X32 OSC 연결로 방송 버스(Bus 11–12) 레벨·6-Band EQ·컴프·GR을 대체 표시하고 정밀 LUFS·클리핑·PC 파형만 X-USB 연결 필요로 구분하며, UMIK-1은 USB 시리얼이 "1"로 고정되어 miniDSP 보정 파일(.txt) 수동 등록 및 macOS 입력 볼륨 기준 안내를 제공 → prototypes/main-screen.html
