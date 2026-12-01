<?php
/** @var string|null $token */
$token ??= np_form_token();
$enabled = $token !== null && np_cfg('leads.enabled', false);
?>
<form class="lead-form" action="/lead.php" method="post" data-lead-form data-goal-submit="lead_zamer">
  <input type="hidden" name="form_id" value="zamer_stub">
  <input type="hidden" name="token" value="<?= e($token ?? '') ?>">
  <input type="hidden" name="page_url" value="">
  <input type="hidden" name="referrer" value="">
  <input type="hidden" name="utm_source" value="">
  <input type="hidden" name="utm_medium" value="">
  <input type="hidden" name="utm_campaign" value="">
  <input type="hidden" name="utm_content" value="">
  <input type="hidden" name="utm_term" value="">
  <input type="hidden" name="yclid" value="">
  <input type="hidden" name="ym_client_id" value="">
  <div class="hp" aria-hidden="true">
    <label for="lead-website">Сайт</label>
    <input id="lead-website" type="text" name="website" tabindex="-1" autocomplete="off">
  </div>

  <div class="field">
    <label for="lead-name">Как к вам обращаться</label>
    <input id="lead-name" name="name" type="text" required minlength="2" maxlength="50" autocomplete="given-name" placeholder="Анна" aria-describedby="lead-name-error">
    <p class="field__error" id="lead-name-error" aria-live="polite"></p>
  </div>
  <div class="field">
    <label for="lead-phone">Телефон</label>
    <input id="lead-phone" name="phone" type="tel" required inputmode="tel" autocomplete="tel" placeholder="+7 (___) ___-__-__" aria-describedby="lead-phone-error">
    <p class="field__error" id="lead-phone-error" aria-live="polite"></p>
  </div>
  <div class="field">
    <label for="lead-comment">Комментарий <span class="muted">— необязательно</span></label>
    <textarea id="lead-comment" name="comment" rows="3" maxlength="1000" placeholder="Например: 2 комнаты, около 35 м², нужны светильники" aria-describedby="lead-comment-error"></textarea>
    <p class="field__error" id="lead-comment-error" aria-live="polite"></p>
  </div>
  <div class="field">
    <label class="check">
      <input type="checkbox" name="consent" value="1" required aria-describedby="lead-consent-error">
      <span>Даю <a href="/soglasie-na-obrabotku-personalnyh-dannyh/" target="_blank">согласие на обработку персональных данных</a> и принимаю <a href="/politika-konfidencialnosti/" target="_blank">политику</a></span>
    </label>
    <p class="field__error" id="lead-consent-error" aria-live="polite"></p>
  </div>
  <button class="btn btn--cta btn--block" type="submit"<?= $enabled ? '' : ' disabled' ?>>Вызвать замерщика бесплатно</button>
  <p class="form-status" role="status" aria-live="polite"><?= $enabled ? '' : 'Приём заявок через сайт ещё настраивается. Позвоните или напишите нам — контакты ниже.' ?></p>
  <p class="form-note muted">Перезвоним в рабочее время. Замер и образцы полотен — бесплатно.</p>
</form>
