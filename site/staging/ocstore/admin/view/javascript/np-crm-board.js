document.addEventListener('DOMContentLoaded', function () {
  const board = document.querySelector('[data-crm-board]');
  const form = document.querySelector('[data-stage-transfer]');
  if (!board || !form) return;

  const inputs = form.elements;
  let dragged;
  board.addEventListener('dragstart', event => {
    const card = event.target.closest('[data-board-deal]');
    if (!card || !event.dataTransfer) return;
    dragged = { deal: card.dataset.boardDeal, from: card.closest('[data-stage]').dataset.stage };
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', dragged.deal);
  });
  board.addEventListener('dragend', () => { dragged = null; });

  function destination(event) {
    const stage = event.target.closest('[data-stage-active="1"]');
    return dragged && stage && dragged.from !== stage.dataset.stage ? stage : null;
  }

  board.addEventListener('dragover', event => {
    if (destination(event)) event.preventDefault();
  });
  board.addEventListener('drop', event => {
    const stage = destination(event);
    if (!stage) return;
    event.preventDefault();
    inputs.deal.value = dragged.deal;
    inputs.from.value = dragged.from;
    inputs.to.value = stage.dataset.stage;
    dragged = null;
    if (stage.dataset.stageLost === '1' && inputs.reason) {
      inputs.reason.value = '';
      inputs.reason.focus();
      return;
    }
    form.requestSubmit();
  });
});
