import {
  Router,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from "express";

/**
 * Envuelve un handler async de Express 4: cualquier rechazo/excepción se
 * reenvía a `next(err)` y termina en el manejador global de errores de app.ts
 * (500 genérico, o 502 uniforme para errores marcados de Siesa). Sin esto, un
 * rechazo no capturado en un handler async deja la petición COLGADA (Express 4
 * no maneja promesas rechazadas).
 *
 * El genérico permite tipar el request (p. ej. AuthenticatedRequest) sin
 * casts en cada ruta.
 */
export function asyncHandler<Req extends Request = Request>(
  handler: (req: Req, res: Response, next: NextFunction) => Promise<unknown>,
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(handler(req as Req, res, next)).catch(next);
  };
}

const METODOS_ROUTER = ["get", "post", "put", "patch", "delete"] as const;

/**
 * Router de Express 4 cuyos handlers pasan todos por `asyncHandler`: un rechazo
 * en cualquiera de ellos llega al manejador global de errores en vez de dejar
 * la petición colgada. Es un reemplazo directo de `Router()` (mismas firmas);
 * los manejadores de error (4 argumentos) no se envuelven.
 */
export function crearRouterAsync(): Router {
  const router = Router();
  for (const metodo of METODOS_ROUTER) {
    const original = router[metodo].bind(router) as (...args: unknown[]) => Router;
    (router as unknown as Record<string, unknown>)[metodo] = (...args: unknown[]) =>
      original(
        ...args.map((arg) =>
          typeof arg === "function" && arg.length < 4
            ? asyncHandler(
                arg as (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
              )
            : arg,
        ),
      );
  }
  return router;
}
