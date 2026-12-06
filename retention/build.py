import json,sys,re
src=open('/mnt/project-files/launch-emails/free-pack-dec6/build.py').read()
exec(src[src.index("C='https://cdn"):src.index('# Email 1')])
D='/mnt/project-files/launch-emails/retention-dec6/'
IMG.update(json.load(open(D+'img.json')))
IMG.update({'co2-unlocks':'43a1f85d-b464-4531-8cd2-e33e0205bcea','co2-note':'23171223-09c3-4510-aedc-5151661aa2bb','vault':'f62be2b2-4320-49d7-abec-694a11e21633'})
def raw(html): return f'<tr><td style="padding:0;{BG}">{html}</td></tr>'
SPACER=p('&nbsp;',8,8,'#0b1114','0 32px 14px')
TAIL='Cardbit LLC. Hosted by Poke-Collect. US only, 18+.'
out={}

# 1A Low balance, repeat buyers
c='low_balance'; buy=u('/cardbits?promo=COMEBACK10',c)
b=(img('lb-hero',buy,'Your Cardbits are running low. Top up and keep ripping.')
 + img('lb-code',buy,'+10% bonus Cardbits on your next top-up with code COMEBACK10. Already added when you tap the button. Up to 1,000 bonus Cardbits, one use.')
 + img('lb-body',buy,'Your balance just dipped below the price of our cheapest pack. Top up any amount and your Cardbits land the moment your payment goes through, so you can get right back to ripping real cards.')
 + img('lb-tiles',buy,'Any amount: 100 Cardbits = $1. Lands in seconds. Pay with Apple Pay, Google Pay or card.')
 + img('lb-btn10',buy,'Top Up With +10% Bonus')
 + img('vault',u('/how-it-works',c),'Your Vault: keep it, sell it back instantly for Cardbits, or ship it to your door (US only).') + SPACER)
f=f'Code COMEBACK10: 10% of the Cardbits in one completed top-up as bonus Cardbits (rounded down), up to 1,000 bonus Cardbits, one use per account. The bonus is taken back if the top-up is refunded or charged back. We may end this offer at any time. Bonus Cardbits are promotional. Cardbits are store credit on cardbit.com (100 Cardbits = $1) and have no cash value. Top-ups are final sale. Purchases not available in WA, HI, UT, ID or NV, or over a VPN or proxy. {TAIL}'
out['retention-1a-low-balance.html']=page('Your Cardbits Are Running Low','Your balance dipped below our cheapest pack. Top up with +10% bonus Cardbits, code COMEBACK10.',c,b,f)

# 1B Low balance, never topped up
c='low_balance_first'; buy=u('/cardbits',c)
b=(img('lf-hero',buy,'Out of Cardbits? Keep ripping with +20% bonus Cardbits on your first top-up. No cap. Apple Pay, Google Pay or card.')
 + img('lf-body',buy,'You have used the Cardbits in your account. Your first top-up gets 20% extra as bonus Cardbits on any amount, with no cap, and the bonus lands the moment your payment goes through.')
 + img('lf-btn',buy,'Top Up With +20% Bonus')
 + img('co2-unlocks',u('/how-it-works',c)+'#first-topup-unlocks','Your first top-up also unlocks chat, trades, Spark Shop cards, and mission and badge rewards.')
 + img('co2-note',u('/how-it-works',c)+'#first-topup-unlocks','Missions, badges and Pokedex progress keep counting before you top up. Your first top-up unlocks the rewards you have already earned.') + SPACER)
f=('First top-up bonus: 20% of the Cardbits in your first completed Cardbits purchase (rounded down), with no maximum. One per person, payment card and device; accounts that have already bought Cardbits don&rsquo;t qualify. The bonus is taken back if the purchase is refunded or charged back. What your first top-up unlocks: cardbit.com/policies#first-topup-unlocks. Top-ups are final sale. Bonus Cardbits are promotional and have no cash value. Purchases not available in WA, HI, UT, ID or NV, or over a VPN or proxy. '+TAIL)
out['retention-1b-low-balance-first.html']=page('Out Of Cardbits? +20% On Your First Top-Up','Your first top-up gets 20% extra as bonus Cardbits on any amount, with no cap.',c,b,f)

# 2 Ship your hit
c='ship_your_hit'; ship=u('/ship-together',c)
def hero_tier():
    one=lambda k,alt: img(k,ship,alt)
    return ('{% if event.tier == "Legendary" %}'+one('sh-hero-legendary','Legendary pull: your hit is ready to ship home. It is a real card, held for you in My Vault.')
      +'{% elif event.tier == "Epic" %}'+one('sh-hero-epic','Epic pull: your hit is ready to ship home. It is a real card, held for you in My Vault.')
      +'{% else %}'+one('sh-hero-hit','Big pull: your hit is ready to ship home. It is a real card, held for you in My Vault.')+'{% endif %}')
card=('{% if event.item_image_url %}'+raw(f'<table role="presentation" width="100%"><tr><td align="center" style="padding:4px 0 14px;{BG}"><a href="{ship}"><img src="{{{{ event.item_image_url }}}}" width="220" alt="{{{{ event.item_name }}}}" style="width:220px;max-width:60%;border-radius:12px;display:block;margin:0 auto;"></a></td></tr></table>')+'{% endif %}')
b=(hero_tier() + card
 + img('sh-steps',ship,'How shipping works: pick it in My Vault and add any other cards (one box, one fee). $6 or 600 Cardbits, free with 30+ cards or 10,000+ Cardbits in card value. Out within 48 hours, US only, tracking emailed.')
 + img('sh-btn',ship,'Ship My Hit')
 + img('sh-note',u('/vault',c),'Not ready yet? It stays safe in My Vault until you are. Pack Pass Pro and Ultimate members get free Ship Together shipments every month.') + SPACER)
f=('Shipping: $6 or 600 Cardbits per shipment; shipments of 30 or more cards, or 10,000 Cardbits or more in card value, ship free. US addresses only. Shipments are processed within 48 hours (newer accounts: after a 72-hour window following a purchase), and an account may get a short security review first. Pack Pass free shipments: Pro 1 and Ultimate 2 per month. Details: cardbit.com/how-it-works. '+TAIL)
out['retention-2-ship-your-hit.html']=page('Your Hit Is Ready To Ship','Your big pull is still in My Vault. Ship it home in one box, out within 48 hours.',c,b,f)

# 3 Restock
c='pack_restock'
go='{{ event.item_url|default:"https://cardbit.com/packs" }}?utm_source=klaviyo&amp;utm_medium=email&amp;utm_campaign='+c
NAMES={'mystery':'Mystery Pack','booster':'Booster Pack','gold':'Gold Pack','japanese':'Japanese Pack','wildcard':'Wildcard Pack','chase':'Chase Pack','collector':'Collector Pack','bit':'Bit Pack'}
h=''
for i,(k,n) in enumerate(NAMES.items()):
    h+=('{% if' if i==0 else '{% elif')+f' event.edition_key == "{k}" %}}'+img(f'rs-hero-{k}',go,f'{n} is back in stock: just restocked.')
h+='{% else %}'+img('rs-hero-generic',go,'A pack you opened just restocked.')+'{% endif %}'
b=(h + img('rs-body',go,'You have opened this pack before, and a fresh batch of real cards was just added to its pool. Every pack is drawn with Verified Shuffle, and every card you pull is yours to keep, ship home or sell back.')
 + img('rs-btn',go,'See The Restock')
 + img('vault',u('/how-it-works',c),'Your Vault: keep it, sell it back instantly for Cardbits, or ship it to your door (US only).') + SPACER)
f=f'You&rsquo;re getting this because you opened this pack before. Packs sell out; what&rsquo;s left is shown on the pack page. Cardbits have no cash value. Purchases not available in WA, HI, UT, ID or NV, or over a VPN or proxy. {TAIL}'
out['retention-3-restock.html']=page('Just Restocked','A pack you opened just got a fresh batch of real cards.',c,b,f)

# 4 Pack Pass invite
c='pack_pass_invite'; pas=u('/pass',c)
b=(img('pp2-hero',pas,'Pack Pass: more Cardbits every month, plus +20% bonus Cardbits on your first month. Plus $24.99 a month: 2,550 Cardbits, +500 month 1. Pro $49.99: 5,150, +1,000 month 1. Ultimate $199.99: 21,000, +4,000 month 1.')
 + img('pp-body',pas,'You are a regular now, so here is the easy way to keep your balance full. Pack Pass adds your Cardbits automatically every month, with bonus Cardbits on top and perks you cannot get any other way.')
 + img('pp-perks',pas,'Perks: +15 to 50% XP and +5 to 15% Sparks on every paid pack, free shipping each month on Pro and Ultimate, animated icon rings and a portrait frame, every emote plus sleeves and reveal effects on Pro and up, +3% Cardbits on buybacks on Ultimate.')
 + img('pp2-btn',pas,'Claim +20% On Month 1') + SPACER)
f=('Pack Pass renews automatically every month at the plan&rsquo;s price until you cancel. Cancel any time on cardbit.com/pass or by emailing support@cardbit.com, at least a day before your renewal date; perks last through the month you paid for. Plan Cardbits are store credit (100 = $1), never cash. First-month bonus: an account&rsquo;s first paid Pack Pass month adds 20% of that plan&rsquo;s monthly Cardbits as bonus Cardbits (Plus 500, Pro 1,000, Ultimate 4,000), once per account; it&rsquo;s taken back if that payment is refunded or charged back. We may end this offer at any time. Bonus Cardbits are promotional. Daily Spins, giveaway entries and the leaderboard stay free for everyone. Not available in HI, ID, NV, UT, WA. '+TAIL)
out['retention-4-pack-pass.html']=page('More Cardbits Every Month','+20% bonus Cardbits on your first Pack Pass month. Cardbits every month, cancel any time.',c,b,f)

# 5 Abandoned top-up, repeat buyers (+10% code)
IMG.update({'co1-hero':'93ec8dd7-c9aa-46b7-ac49-36e0939563aa','co1-help':'c3a59a78-75d2-4fae-88ed-458115771319'})
c='abandoned_checkout_repeat'; buy=u('/cardbits?promo=COMEBACK10',c)
b=(img('co1-hero',buy,'Your packs are one tap away. Pay with Apple Pay, Google Pay or card.')
 + img('ab-body',buy,'You started a top-up on cardbit.com but it did not go through. Your Cardbits are still one tap away, and this time we are adding +10% bonus Cardbits when you finish.')
 + img('lb-code',buy,'+10% bonus Cardbits on your next top-up with code COMEBACK10. Already added when you tap the button. Up to 1,000 bonus Cardbits, one use.')
 + img('ab-btn10',buy,'Finish With +10% Bonus')
 + img('co1-help',u('/how-it-works',c),'Why finish now: Cardbits credited instantly, secure checkout by Stripe, and a real person answers if you reply.') + SPACER)
f='Code COMEBACK10: 10% of the Cardbits in one completed top-up as bonus Cardbits (rounded down), up to 1,000 bonus Cardbits, one use per account. The bonus is taken back if the top-up is refunded or charged back. We may end this offer at any time. Bonus Cardbits are promotional. Card declined or checkout froze? Reply to this email and we&rsquo;ll sort it out. Top-ups are final sale. Cardbits have no cash value. Purchases not available in WA, HI, UT, ID or NV, or over a VPN or proxy. '+TAIL
out['retention-5-abandoned-repeat.html']=page('Finish Your Top-Up: +10% Bonus','Finish your top-up and get +10% bonus Cardbits with code COMEBACK10.',c,b,f)

for k,v in out.items():
    open(D+k,'w').write(v); print(k,len(v.encode()))
