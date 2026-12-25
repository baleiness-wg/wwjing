import axios from 'axios'

export class YhsResult<T> {
    // code
    private readonly code: number
    // msg
    private readonly message: string | undefined = undefined
    // data
    private readonly data: T | undefined = undefined

    /**
     * 构造函数
     * @param code 状态码
     * @param msg 消息
     * @param data 返回数据
     */
    public constructor(code: number | string, msg?: string, data?: T) {
        this.code = Number(code)
        this.msg = msg ?? undefined
        this.data = data ?? undefined
    }

    // 失败静态工厂方法
    public static fail(code: number, msg: string): YhsResult<void> {
        return new YhsResult<void>(code, msg, undefined)
    }

    // 未知错误
    public static failUnknown(msg: string = '未知错误'): YhsResult<void> {
        return new YhsResult<void>(-1, msg, undefined)
    }

    // 401
    public static fail401(msg: string = '身份认证失败,请重新登录!'): YhsResult<void> {
        return new YhsResult<void>(401, msg, undefined)
    }

    // 403
    public static fail403(msg: string = '无访问权限!'): YhsResult<void> {
        return new YhsResult<void>(403, msg, undefined)
    }

    // 404
    public static fail404(msg: string = '页面不存在'): YhsResult<void> {
        return new YhsResult<void>(404, msg, undefined)
    }

    // 500
    public static fail500(msg: string = '服务端异常'): YhsResult<void> {
        return new YhsResult<void>(500, msg, undefined)
    }

    // 成功静态工厂方法（可选）
    public static ok(): YhsResult<void> {
        return new YhsResult<void>(0, 'OK', undefined)
    }

    /**
     * 成功（带返回数据）
     */
    public static okData<T>(data: T): YhsResult<T> {
        return new YhsResult<T>(0, 'OK', data)
    }

    public toJSON() {
        return {
            code: this.code,
            msg: this.msg,
            data: this.data,
        }
    }

    /**
     * 直接转为 JSON 字符串
     */
    public stringify(): string {
        return JSON.stringify(this.toJSON(), null, 2)
    }

    /** 获取状态码 */
    public getCode(): number | undefined {
        return this.code
    }

    /** 获取返回消息 */
    public getMsg(): string | undefined {
        return this.msg
    }

    /** 获取数据 */
    public getData(): T | undefined {
        return this.data
    }

    // 判断是否存在数据
    public hasData(): this is YhsResult<T> {
        return this.data !== undefined
    }

    /** 是否成功（根据状态码为0判断） */
    public isOk(): boolean {
        return this.code === 0
    }

    // 参数转换
    static from<U>(yhsResult: YhsResult<U>): YhsResult<U> {
        return new YhsResult(yhsResult.code, yhsResult.msg ?? yhsResult.message, yhsResult.data)
    }
}

export async function httpSafe<T>(fn: () => Promise<YhsResult<T>>): Promise<YhsResult<T | void>> {

    try {
        return await fn()
    } catch (error) {
        if (axios.isAxiosError(error)) {
            const backendCode = error.response?.data?.code
            const backendMsg = error.response?.data?.msg ?? error.response?.data?.message

            const finalCode = backendCode ?? error.response?.status ?? -1
            const finalMsg = backendMsg ?? error.message

            return YhsResult.fail(finalCode, finalMsg)
        }

        if (error instanceof Error) {
            return YhsResult.fail(-1, '请检查你的网络!')
        }
    }

    return YhsResult.failUnknown()
}
