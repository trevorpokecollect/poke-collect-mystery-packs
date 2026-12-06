exec(open('/home/claude/gen/txt/base.py').read())
W='<b class="o" style="color:#ffffff">'
C='<b class="o" style="color:#00e6e1">'
def para(name,h,html,size=21,lh=31,col='#e8f1f2',pad='20px 32px 10px',align='left'):
    shot(name,h,f'<div style="padding:{pad};font-size:{size}px;line-height:{lh}px;color:{col};text-align:{align}">{html}</div>')
# Free Pack Not Opened
para('t-fp-body',160,f'Every Cardbit account gets {W}one free Welcome Pack</b>, and yours hasn&rsquo;t been opened yet. Spin to see which pack you get, rip it open, and the real cards it holds are yours to keep, ship home or sell back for Cardbits.')
para('t-fp-signed',92,f'Already signed in on cardbit.com? The button takes you straight to the spin. You can also find it any time in your account menu under {W}Free Pack</b>.',size=18,lh=27,col='#b4c4c6',pad='6px 32px 8px')
# +20%
para('t-tu-body',160,f'You ripped your free Welcome Pack. Now make your first top-up count: your first Cardbits purchase gets {C}20% extra as bonus Cardbits</b>, with no cap. The bonus lands the moment your top-up goes through.')
para('t-tu-unlock',100,f'Your first top-up also {C}unlocks</b> chat, trades, Spark Shop cards, bonus codes, and the mission and badge rewards you&rsquo;ve already earned.',pad='4px 32px 10px')
para('t-tu-signin',56,'Sign in with this email address so the bonus finds your account.',size=18,lh=27,col='#b4c4c6',pad='6px 32px 6px')
