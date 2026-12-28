(function () {
  // Contact form: send in place. Without JavaScript it submits normally.
  var form = document.getElementById('contact-form');
  var status = document.getElementById('form-status');
  if (form && window.fetch) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var button = form.querySelector('button');
      button.disabled = true;
      status.textContent = 'Sending your message.';
      fetch(form.action, { method: 'POST', body: new FormData(form), headers: { Accept: 'application/json' } })
        .then(function (r) {
          if (!r.ok) throw new Error(r.status);
          form.reset();
          status.textContent = 'Message sent. I will reply to the email address you gave.';
        })
        .catch(function () {
          status.textContent = 'The message did not go through. Please email asif.zamee@gmail.com instead.';
        })
        .then(function () { button.disabled = false; });
    });
  }

  // Photos open full size in a dialog.
  var dialog = document.getElementById('viewer');
  if (dialog && dialog.showModal) {
    var img = dialog.querySelector('img');
    document.querySelectorAll('a[data-view]').forEach(function (a) {
      a.addEventListener('click', function (e) {
        e.preventDefault();
        img.src = a.href;
        img.alt = a.querySelector('img').alt;
        dialog.showModal();
      });
    });
    dialog.addEventListener('click', function () { dialog.close(); });
  }
})();
