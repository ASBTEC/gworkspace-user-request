/**
 * RequestState.js
 *
 * The account-request lifecycle modeled as an explicit state machine,
 * instead of a handful of loosely related booleans. This makes "where is
 * this request right now, and what is legal to do next" a single, testable
 * question instead of scattered ad hoc checks.
 *
 *   PENDING_FIRST_APPROVAL --reject--> REJECTED_BY_FIRST_APPROVER
 *          |
 *        approve
 *          v
 *   PENDING_FINAL_APPROVAL --reject--> REJECTED_BY_FINAL_APPROVER
 *          |
 *        approve
 *          v
 *   PENDING_PROVISIONING --error--> PROVISIONING_ERROR
 *          |
 *          v
 *      PROVISIONED
 *          |
 *          v
 *      WELCOME_SENT
 */

var RequestState = (function () {
  var STATUS = {
    PENDING_FIRST_APPROVAL: 'PENDING_FIRST_APPROVAL',
    REJECTED_BY_FIRST_APPROVER: 'REJECTED_BY_FIRST_APPROVER',
    PENDING_FINAL_APPROVAL: 'PENDING_FINAL_APPROVAL',
    REJECTED_BY_FINAL_APPROVER: 'REJECTED_BY_FINAL_APPROVER',
    PENDING_PROVISIONING: 'PENDING_PROVISIONING',
    PROVISIONING_ERROR: 'PROVISIONING_ERROR',
    PROVISIONED: 'PROVISIONED',
    WELCOME_SENT: 'WELCOME_SENT',
  };

  var STAGE = {
    FIRST: 'first',
    FINAL: 'final',
  };

  var ACTION = {
    APPROVE: 'approve',
    REJECT: 'reject',
  };

  /**
   * Table of legal (currentStatus, stage, action) -> nextStatus transitions.
   * Anything not listed here is illegal (e.g. replaying a stale link,
   * approving at the wrong stage, double-approving).
   */
  var TRANSITIONS = [
    {
      from: STATUS.PENDING_FIRST_APPROVAL,
      stage: STAGE.FIRST,
      action: ACTION.APPROVE,
      to: STATUS.PENDING_FINAL_APPROVAL,
    },
    {
      from: STATUS.PENDING_FIRST_APPROVAL,
      stage: STAGE.FIRST,
      action: ACTION.REJECT,
      to: STATUS.REJECTED_BY_FIRST_APPROVER,
    },
    {
      from: STATUS.PENDING_FINAL_APPROVAL,
      stage: STAGE.FINAL,
      action: ACTION.APPROVE,
      to: STATUS.PENDING_PROVISIONING,
    },
    {
      from: STATUS.PENDING_FINAL_APPROVAL,
      stage: STAGE.FINAL,
      action: ACTION.REJECT,
      to: STATUS.REJECTED_BY_FINAL_APPROVER,
    },
  ];

  /**
   * @returns {{allowed: boolean, nextStatus: (string|null), error: (string|null)}}
   */
  function canTransition(currentStatus, stage, action) {
    var match = TRANSITIONS.filter(function (transition) {
      return transition.from === currentStatus && transition.stage === stage && transition.action === action;
    })[0];

    if (!match) {
      return {
        allowed: false,
        nextStatus: null,
        error: 'Illegal transition: status=' + currentStatus + ' stage=' + stage + ' action=' + action,
      };
    }

    return { allowed: true, nextStatus: match.to, error: null };
  }

  return {
    STATUS: STATUS,
    STAGE: STAGE,
    ACTION: ACTION,
    canTransition: canTransition,
  };
})();

// eslint-disable-next-line no-undef
if (typeof module !== 'undefined' && module.exports) {
  module.exports = RequestState;
}
