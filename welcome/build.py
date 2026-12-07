# Builds the 5 Welcome/Founding flow emails from Klaviyo-hosted art (ids in img.json).
import json
src=open('/mnt/project-files/launch-emails/free-pack-dec6/build.py').read()
exec(src[src.index("C='https://cdn"):src.index('# Email 1')])
D='/mnt/project-files/launch-emails/welcome-dec7/'
IMG=json.load(open(D+'img.json'))
SP='<tr><td style="padding:0;height:14px;line-height:14px;font-size:0;background-color:#0b1114;background-image:linear-gradient(#0b1114,#0b1114);">&nbsp;</td></tr>'
TAIL='Cardbit LLC. Hosted by Poke-Collect. US only, 18+. Cardbits are store credit on cardbit.com (100 Cardbits = $1) and have no cash value. Purchases not available in WA, HI, UT, ID or NV, or over a VPN or proxy.'
FT=('First Top-Up Bonus: 20% of the Cardbits in your first completed Cardbits purchase as bonus Cardbits (rounded down), no maximum, once per person, payment card and device; taken back if the purchase is refunded or charged back. Gift cards don&rsquo;t count. ')
out={}

c='welcome_1_free_pack'; spin=u('/sign-in?return_to=%2Fpacks%3Ffree-pack%3D1',c)
b=(img('w1-hero',spin,'Welcome to Cardbit. Rip real Pokemon packs online. Your first pack is free.')
 + img('w1-steps',spin,'1. Spin for your free pack: join email and text alerts with a US mobile number, then spin. 2. Rip it open: the real cards inside land in My Vault. 3. Keep, ship or sell back for Cardbits.')
 + img('w1-btn',spin,'Spin For My Free Pack')
 + img('w1-held',u('/how-it-works',c)+'#first-topup-unlocks','Saved for you: 500 Welcome Cardbits. Joining email and text alerts saves them. They move to your balance with your first top-up, plus +20% bonus Cardbits.')
 + img('w1-note',u('/packs',c),'Already opened your free pack? Pick your next one on the Packs page, or find any unclaimed free pack in your account menu under Free Pack.') + SP)
f=('Welcome Pack: one per person and one per browser or device. Requires Cardbit email news and a US mobile number for text alerts (unsubscribe any time and keep your cards). The pack is picked at random from the packs on sale and in stock. Unused Welcome Pack cards are sold back automatically after 7 days with no account activity. Welcome Rewards: 200 Cardbits for email news and 300 for text alerts, added to your balance with your first Cardbits purchase. '+FT+'Full terms: cardbit.com/policies. '+TAIL)
out['welcome-1-free-pack.html']=page('Welcome To Cardbit: Your First Pack Is Free','Spin for your free Welcome Pack. The real cards inside are yours to keep, ship or sell back.',c,b,f)

c='welcome_2_meet_latch'; packs=u('/packs',c)
b=(img('w2-hero',packs,'Meet Latch, your host at the pack counter.')
 + img('w2-body',packs,'Latch saved you a spot. Every pack pulls from its own pool of real Pokemon cards, shuffled with Verified Shuffle before you buy. Pick one, rip it online, and the card is yours the moment it is assigned.')
 + img('w2-packs',packs,'Packs: Booster, 5 cards, 1,200 Cardbits. Mystery, 1 card, 1,000. Gold, 1 card, 3,500. Japanese, 1 card, 1,000. Wildcard, 1 card, 500. Plus limited-time packs. 100 Cardbits = $1.')
 + img('w2-btn',packs,'Shop Packs')
 + img('w2-shop',u('/shop',c),'Hunting one exact card? The Card Shop sells real singles by printing and condition, and they land in My Vault the same way.') + SP)
f=('Pack prices are shown in Cardbits and can change; the current price is on each pack page. Packs sell out, and limited-time packs are sold only until their end time. Every pack is drawn with Verified Shuffle: cardbit.com/verified-shuffle. '+TAIL)
out['welcome-2-meet-latch.html']=page('Meet Latch And The Packs','Five everyday packs plus limited drops. Every pull is a real card.',c,b,f)

c='welcome_3_vault'; vault=u('/vault',c)
b=(img('w3-hero',vault,'Your Vault. The reveal is online. The card is real.')
 + img('w3-rows',vault,'Keep it: held for you in My Vault, no storage fees. Sell it back instantly for Cardbits at the offer shown. Ship it home: $6 or 600 Cardbits a box, free with 30+ cards or 10,000+ Cardbits in card value, US only.')
 + img('w3-body',u('/ship-together',c),'Want them in hand? Pick any cards in My Vault and they ship together in one box for one fee. Shipments usually go out within 48 hours, with tracking emailed.')
 + img('w3-btn',vault,'Open My Vault') + SP)
f=('Shipping: $6 or 600 Cardbits per shipment; 30 or more cards, or 10,000 Cardbits or more in card value, ship free. US addresses only. Shipments are usually processed within 48 hours (newer accounts may wait up to 72 hours after a purchase), and an account may get a short security review first. Sell Back offers change daily and are confirmed before you sell. Cards held 12 months with no account activity are sold back automatically at that day&rsquo;s offer, with reminders first. Details: cardbit.com/how-it-works. '+TAIL)
out['welcome-3-vault.html']=page('The Reveal Is Online. The Card Is Real.','Keep it, sell it back for Cardbits, or ship it home in one box.',c,b,f)

c='welcome_4_first_topup'; buy=u('/cardbits',c)
b=(img('w4-hero',buy,'Make your first top-up count: +20% bonus Cardbits on any amount, no cap. Apple Pay, Google Pay or card.')
 + img('w4-math',buy,'$10 = 1,000 + 200 bonus = 1,200 Cardbits. $50 = 5,000 + 1,000 bonus = 6,000. $100 = 10,000 + 2,000 bonus = 12,000.')
 + img('w4-held',u('/how-it-works',c)+'#first-topup-unlocks','Also unlocks: your saved Cardbits. Welcome Cardbits waiting in your account move to your balance the moment your first top-up goes through.')
 + img('w4-guar',u('/policies',c)+'#first-pack','First Pack Guarantee: if the cards in your first paid pack after your first top-up sell back for less than you paid, we add the difference as bonus Cardbits.')
 + img('w4-btn',buy,'Top Up With +20% Bonus') + SP)
f=(FT+'First Pack Guarantee: the first paid pack opened after your first Cardbits purchase; if the current Sell Back offers for its cards add up to less than the pack price, the difference is added as bonus Cardbits, up to 1,200; once per person (cardbit.com/policies#first-pack). Bonus Cardbits are promotional. Top-ups are final sale. '+TAIL)
out['welcome-4-first-topup.html']=page('Your First Top-Up Gets +20% Bonus Cardbits','Any amount, no cap. Your saved Welcome Cardbits unlock too.',c,b,f)

c='founding_confirmation'; buy=u('/cardbits',c)
hero=('{% if person|lookup:\'waitlist_text_consent\' %}'+img('f1-hero-1000',buy,'Founding Collector: your +1,000 Founding Cardbits are reserved. 400 for your email + 600 for text alerts. Unlocks with your first top-up, plus your badge.')
 +'{% else %}'+img('f1-hero-400',buy,'Founding Collector: your +400 Founding Cardbits are reserved. Unlocks with your first top-up, plus your badge.')+'{% endif %}')
b=(hero
 + img('f1-steps',buy,'1. Sign in with this email. 2. Top up any amount; the smallest is $10, and first top-ups get +20% too. 3. Your Founding Cardbits and Founding Collector badge land right away.')
 + img('f1-btn',buy,'Unlock My Founding Bonus')
 + img('f1-note',u('/packs',c),'Want to look around first? Every account gets one free Welcome Pack: spin for it on the Packs page, and the real cards inside are yours to keep, ship or sell back.') + SP)
f=('Founding Collector bonus: 400 Cardbits for your waitlist email, plus 600 more if you joined with a US mobile number and the text-alert box ticked. Added once, after your first completed top-up on a Cardbit account using the email you joined the waitlist with; it replaces the standard Welcome Rewards. One per person, email and phone number. '+FT+'Bonus Cardbits are promotional. Top-ups are final sale. '+TAIL)
out['founding-confirmation.html']=page('Your Founding Bonus Is Reserved','Your Founding Cardbits land the moment your first top-up goes through.',c,b,f)

for k,v in out.items():
    open(D+k,'w').write(v); print(k,len(v.encode()))
