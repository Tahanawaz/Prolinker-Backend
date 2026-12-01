/**
 * AI features (Phase 6): smart worker matching, category auto-detection and an
 * English/Urdu support chatbot. Contracts live in ./types; these placeholders
 * are swapped for real implementations later without touching callers.
 */
import { AppError } from '../lib/AppError';
import type {
  AiServices,
  CategoryClassifier,
  CategoryPrediction,
  ChatbotReply,
  MatchWeights,
  RankedWorker,
  SupportChatbot,
  WorkerMatcher,
} from './types';

export type * from './types';

/** Default factor weights for worker matching (sum = 1). */
export const DEFAULT_MATCH_WEIGHTS: MatchWeights = {
  distance: 0.3,
  rating: 0.25,
  skills: 0.2,
  availability: 0.15,
  tevta: 0.1,
};

class NotImplementedWorkerMatcher implements WorkerMatcher {
  rank(): Promise<RankedWorker[]> {
    return Promise.reject(AppError.notImplemented('Smart worker matching'));
  }
}

class NotImplementedCategoryClassifier implements CategoryClassifier {
  detect(): Promise<CategoryPrediction[]> {
    return Promise.reject(AppError.notImplemented('Category auto-detection'));
  }
}

class NotImplementedSupportChatbot implements SupportChatbot {
  reply(): Promise<ChatbotReply> {
    return Promise.reject(AppError.notImplemented('Support chatbot'));
  }
}

/** Composition root for AI services. Phase 6 swaps the implementations here only. */
export function createAiServices(): AiServices {
  return {
    matcher: new NotImplementedWorkerMatcher(),
    classifier: new NotImplementedCategoryClassifier(),
    chatbot: new NotImplementedSupportChatbot(),
  };
}
