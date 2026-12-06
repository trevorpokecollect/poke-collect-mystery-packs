// /sign-in/link: the "Sign In To Cardbit" button in the sign-in code email.
// The code arrives in the URL #fragment (never sent to the server). The page fills it in and asks
// for one tap, then posts the normal code check to /sign-in. Mail scanners that open links can't
// use the code up, and without JavaScript the shopper can still type the code.
import type { LoaderFunctionArgs } from "react-router";
import db from "../db.server";
import { currentCustomer, normalizeEmail, safeReturn, validEmail } from "../site/core/auth.server";
import { esc, htmlResponse, simplePage } from "../site/core/simple-page";

export async function loader({ request }: LoaderFunctionArgs) {
  if (process.env.CARDBIT_SITE !== "on") return new Response("Not found", { status: 404 });
  const url = new URL(request.url);
  const returnTo = safeReturn(url.searchParams.get("rt"));
  if (await currentCustomer(db, request)) return Response.redirect(new URL(returnTo, url).toString(), 303);
  // Bug check Dec 5 2026: the email now rides in the #fragment with the code (it used to be ?e=, which put
  // addresses in request logs). Links from before the change still carry ?e= and keep working.
  const legacy = normalizeEmail(url.searchParams.get("e") || "");
  const email = validEmail(legacy) ? legacy : "";
  return htmlResponse(
    simplePage(
      "Sign In",
      `<h1>Sign In to Cardbit</h1><p class="sub" id="who"${email ? "" : " hidden"}>Signing In as <b>${esc(email)}</b></p>
       <form method="post" action="/sign-in" id="f"><input type="hidden" name="intent" value="verify">
       <input type="hidden" name="return_to" value="${esc(returnTo)}">
       <div id="em"${email ? " hidden" : ""}><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="email" required value="${esc(email)}"></div>
       <label for="code">Sign-In Code</label>
       <input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required>
       <button class="btn" type="submit">Sign In</button></form>
       <p class="fine">Not You? <a href="/sign-in?return_to=${encodeURIComponent(returnTo)}">Use a Different Email</a></p>
       <script>(function(){var h=location.hash,c=h.match(/c=(\\d{6})/),e=h.match(/[#&]e=([^&]+)/),q=function(s){return document.getElementById(s)};
       if(e){try{var v=decodeURIComponent(e[1]);q("email").value=v;q("who").querySelector("b").textContent=v;q("who").hidden=false;q("em").hidden=true;}catch(x){}}
       if(c)q("code").value=c[1];if(c||e)history.replaceState(null,"",location.pathname+location.search);if(c&&q("email").value)document.querySelector("#f .btn").focus();})();</script>`,
    ),
  );
}
