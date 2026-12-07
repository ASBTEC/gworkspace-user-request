const RequestState = require('../src/RequestState.js');

describe('RequestState.canTransition', () => {
  test('first-stage approve moves PENDING_FIRST_APPROVAL -> PENDING_FINAL_APPROVAL', () => {
    const result = RequestState.canTransition(
      RequestState.STATUS.PENDING_FIRST_APPROVAL,
      RequestState.STAGE.FIRST,
      RequestState.ACTION.APPROVE
    );
    expect(result).toEqual({
      allowed: true,
      nextStatus: RequestState.STATUS.PENDING_FINAL_APPROVAL,
      error: null,
    });
  });

  test('first-stage reject moves PENDING_FIRST_APPROVAL -> REJECTED_BY_FIRST_APPROVER', () => {
    const result = RequestState.canTransition(
      RequestState.STATUS.PENDING_FIRST_APPROVAL,
      RequestState.STAGE.FIRST,
      RequestState.ACTION.REJECT
    );
    expect(result.nextStatus).toBe(RequestState.STATUS.REJECTED_BY_FIRST_APPROVER);
  });

  test('final-stage approve moves PENDING_FINAL_APPROVAL -> PENDING_PROVISIONING', () => {
    const result = RequestState.canTransition(
      RequestState.STATUS.PENDING_FINAL_APPROVAL,
      RequestState.STAGE.FINAL,
      RequestState.ACTION.APPROVE
    );
    expect(result.nextStatus).toBe(RequestState.STATUS.PENDING_PROVISIONING);
  });

  test('rejects a final-stage action attempted while still pending first approval (wrong stage)', () => {
    const result = RequestState.canTransition(
      RequestState.STATUS.PENDING_FIRST_APPROVAL,
      RequestState.STAGE.FINAL,
      RequestState.ACTION.APPROVE
    );
    expect(result.allowed).toBe(false);
  });

  test('rejects replaying an approval on an already-decided request', () => {
    const result = RequestState.canTransition(
      RequestState.STATUS.REJECTED_BY_FIRST_APPROVER,
      RequestState.STAGE.FIRST,
      RequestState.ACTION.APPROVE
    );
    expect(result.allowed).toBe(false);
  });

  test('rejects any action once a request is fully provisioned', () => {
    const result = RequestState.canTransition(
      RequestState.STATUS.WELCOME_SENT,
      RequestState.STAGE.FINAL,
      RequestState.ACTION.APPROVE
    );
    expect(result.allowed).toBe(false);
  });
});
