from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.enums import TA_LEFT
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Preformatted, ListFlowable, ListItem,
    HRFlowable, KeepTogether,
)

OUT = r"C:\projects\sepolia\TEAM-SETUP.pdf"

navy = colors.HexColor("#0b2447")
accent = colors.HexColor("#1b6ca8")
grey = colors.HexColor("#f2f4f7")
codebg = colors.HexColor("#eef1f5")
notebg = colors.HexColor("#fff8e1")
noteborder = colors.HexColor("#e0a800")

ss = getSampleStyleSheet()

title = ParagraphStyle("title", parent=ss["Title"], fontName="Helvetica-Bold",
                       fontSize=22, leading=26, textColor=navy, spaceAfter=2, alignment=TA_LEFT)
subtitle = ParagraphStyle("subtitle", parent=ss["Normal"], fontSize=10.5, leading=14,
                          textColor=colors.HexColor("#555555"), spaceAfter=10)
step = ParagraphStyle("step", parent=ss["Heading2"], fontName="Helvetica-Bold",
                      fontSize=14, leading=17, textColor=accent, spaceBefore=12, spaceAfter=5)
sub = ParagraphStyle("sub", parent=ss["Heading3"], fontName="Helvetica-Bold",
                     fontSize=11.5, leading=14, textColor=navy, spaceBefore=8, spaceAfter=3)
body = ParagraphStyle("body", parent=ss["Normal"], fontSize=10.5, leading=15, spaceAfter=5)
bullet = ParagraphStyle("bullet", parent=body, spaceAfter=3)
code = ParagraphStyle("code", parent=ss["Code"], fontName="Courier", fontSize=9.5,
                      leading=13, textColor=colors.HexColor("#111111"),
                      backColor=codebg, borderColor=colors.HexColor("#d0d7de"),
                      borderWidth=0.6, borderPadding=6, spaceBefore=2, spaceAfter=6)
note = ParagraphStyle("note", parent=body, backColor=notebg, borderColor=noteborder,
                      borderWidth=0.8, borderPadding=8, spaceBefore=4, spaceAfter=8)


def P(txt):
    return Paragraph(txt, body)


def C(txt):
    return Preformatted(txt, code)


def bullets(items):
    return ListFlowable(
        [ListItem(Paragraph(t, bullet), leftIndent=6, value="bullet") for t in items],
        bulletType="bullet", bulletFontSize=7, leftIndent=12, spaceBefore=2, spaceAfter=6,
    )


story = []
story.append(Paragraph("Sepolia Simulator Proxy", title))
story.append(Paragraph("Setup Guide for Team Members", subtitle))
story.append(HRFlowable(width="100%", thickness=1, color=colors.HexColor("#dddddd"), spaceAfter=8))

story.append(P("This puts a small helper program on <b>your own PC</b>. It lets The "
               "Interceptor simulate Ethereum Sepolia transactions using a free QuickNode "
               "allowance. No accounts, no API keys, and no crypto experience needed. "
               "Takes about 10 minutes."))
story.append(P("<b>You need:</b> a Windows PC, the <i>sepolia</i> folder (from the zip you were "
               "sent), and an internet connection."))
story.append(Paragraph("<b>Golden rule:</b> keep everything inside the <i>sepolia</i> folder, and "
                       "never share the file named <b>.env</b> (it is your personal key).", note))

story.append(Paragraph("Step 1 &mdash; Install Node.js", step))
story.append(P("1. Go to <b>https://nodejs.org</b> in your browser."))
story.append(P("2. Click the big <b>LTS</b> button to download the Windows installer (.msi)."))
story.append(P("3. Run the downloaded file and click <b>Next</b> through every screen to finish."))
story.append(P("To check it worked, open PowerShell and type:"))
story.append(C("node --version"))
story.append(P("You should see something like <font face='Courier'>v22.x.x</font>. If you see "
               "&quot;not recognized&quot;, the install didn't finish &mdash; redo this step, then "
               "close and reopen PowerShell."))
story.append(Paragraph("<b>How to open PowerShell inside the folder:</b> open the <i>sepolia</i> "
                       "folder in File Explorer, click the address bar at the top, type "
                       "<font face='Courier'>powershell</font>, and press Enter.", body))

story.append(Paragraph("Step 2 &mdash; Install the program's parts (one time)", step))
story.append(P("In the PowerShell window, make sure you are inside the <i>sepolia</i> folder, then type:"))
story.append(C("npm install"))
story.append(P("Wait 1&ndash;3 minutes. It will print some warnings &mdash; that's normal and safe."))

story.append(Paragraph("Step 3 &mdash; Create your wallet and get free test money (one time)", step))
story.append(P("Type:"))
story.append(C("npm run setup"))
story.append(P("This does four things automatically:"))
story.append(bullets([
    "Creates a personal test wallet and saves it inside the folder.",
    "Signs you in to QuickNode (free, no account).",
    "Asks QuickNode's faucet for <b>10 free test-USDC</b>.",
    "Buys your first batch of request credits.",
]))
story.append(P("You will see a line like <font face='Courier'>Wallet address: 0x....</font>"))
story.append(Paragraph("<b>If it says the faucet is not responding</b>, get the test money yourself:", body))
story.append(bullets([
    "Open <b>https://faucet.circle.com/</b>",
    "Choose <b>Base Sepolia</b>.",
    "Paste your Wallet address, click the button, and wait.",
]))
story.append(P("Then run <font face='Courier'>npm run setup</font> again."))
story.append(P("To check your test money at any time, type:"))
story.append(C("npm run balance"))
story.append(P("You want the number to be <b>above 0</b>. When it is, run "
               "<font face='Courier'>npm run setup</font> once more so it buys your credits "
               "(it will print something like <font face='Courier'>Credits now: 99999</font>)."))

story.append(Paragraph("Step 4 &mdash; Start it", step))
story.append(P("Type:"))
story.append(C("npm start"))
story.append(P("Leave this window <b>open</b>. When it is ready you will see:"))
story.append(C("READY -> paste this into The Interceptor:  http://localhost:8545"))

story.append(Paragraph("Step 5 &mdash; Use it in The Interceptor", step))
story.append(P("1. Open The Interceptor in your browser."))
story.append(P("2. Add an RPC for Sepolia and paste exactly:"))
story.append(C("http://localhost:8545"))
story.append(P("3. It should accept it with no red error. Done."))

story.append(Paragraph("Everyday use", step))
story.append(bullets([
    "<b>To stop:</b> click the PowerShell window and press <b>Ctrl + C</b>.",
    "<b>To use again later:</b> open PowerShell in the folder and run "
    "<font face='Courier'>npm start</font>. (You only do Steps 1&ndash;3 once.)",
    "The <font face='Courier'>npm start</font> window must stay open while you use The Interceptor.",
]))

story.append(Paragraph("Troubleshooting", step))
story.append(bullets([
    "<b>&quot;node is not recognized&quot;</b> &mdash; Node.js isn't installed. Redo Step 1, then "
    "close and reopen PowerShell.",
    "<b>The Interceptor can't connect</b> &mdash; the <font face='Courier'>npm start</font> window "
    "isn't running, or you closed it.",
    "<b>It says the RPC doesn't support eth_simulateV1</b> &mdash; make sure the RPC URL is exactly "
    "<font face='Courier'>http://localhost:8545</font> (use http, not https, and forward slashes).",
    "<b>It stopped working / out of credits</b> &mdash; run <font face='Courier'>npm run balance</font>. "
    "If the test USDC is 0, get more from https://faucet.circle.com/ (Base Sepolia), then run "
    "<font face='Courier'>npm run setup</font> again.",
    "<b>If the folder contains a .env file that someone sent you &mdash; delete it</b> before starting. "
    "Everyone must create their own (Step 3).",
]))

story.append(Spacer(1, 8))
story.append(Paragraph("What is this actually doing? (optional reading)", step))
story.append(P("The Interceptor needs a Sepolia RPC that supports a feature called "
               "<font face='Courier'>eth_simulateV1</font>. The usual free RPCs don't. This program "
               "quietly forwards The Interceptor's requests to QuickNode, which does support it, and "
               "pays QuickNode with free test-USDC using a tiny automated payment system called "
               "<i>x402</i>. Each person gets their own wallet and their own free monthly allowance."))


def footer(canvas, doc):
    canvas.saveState()
    canvas.setFont("Helvetica", 8)
    canvas.setFillColor(colors.HexColor("#888888"))
    canvas.drawString(20 * mm, 12 * mm, "Sepolia Simulator Proxy \u2014 Setup Guide")
    canvas.drawRightString(A4[0] - 20 * mm, 12 * mm, "Page %d" % doc.page)
    canvas.setStrokeColor(colors.HexColor("#dddddd"))
    canvas.line(20 * mm, 15 * mm, A4[0] - 20 * mm, 15 * mm)
    canvas.restoreState()


doc = SimpleDocTemplate(
    OUT, pagesize=A4,
    leftMargin=20 * mm, rightMargin=20 * mm, topMargin=18 * mm, bottomMargin=20 * mm,
    title="Sepolia Simulator Proxy - Setup Guide", author="Sepolia x402 proxy",
)
doc.build(story, onFirstPage=footer, onLaterPages=footer)
print("Wrote", OUT)
